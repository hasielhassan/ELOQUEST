import React, { useId } from 'react';
import type { Locale, PlayerSkills } from '../core/storage/types';

export interface RadarChartProps {
  skills: PlayerSkills;
  locale: Locale;
}

export const RadarChart: React.FC<RadarChartProps> = ({ skills, locale }) => {
  const es = locale === 'es';
  const rawId = useId().replace(/:/g, '');
  const titleId = `eq-radar-title-${rawId}`;
  const descId = `eq-radar-desc-${rawId}`;

  const axes = [
    { label: es ? 'Táctica' : 'Tactics', val: Math.round(skills.tactics) },
    { label: es ? 'Aperturas' : 'Openings', val: Math.round(skills.openings) },
    { label: es ? 'Finales' : 'Endgames', val: Math.round(skills.endgames) },
    { label: es ? 'Precisión' : 'Precision', val: Math.round(skills.precision) },
    { label: es ? 'Visión' : 'Vision', val: Math.round(skills.vision) },
  ];

  const cx = 150;
  const cy = 136;
  const rMax = 80;

  const getPt = (idx: number, pct: number): [number, number] => {
    const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
    const r = (Math.max(10, Math.min(100, pct)) / 100) * rMax;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const dataPoints = axes.map((a, i) => getPt(i, a.val).join(',')).join(' ');
  const summaryText = axes.map((a) => `${a.label} ${a.val}`).join(', ');

  return (
    <svg
      viewBox="0 0 300 272"
      style={{ width: '100%', maxWidth: 310, margin: '0 auto', display: 'block' }}
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
    >
      <title id={titleId}>
        {es ? 'Radar de habilidades de ajedrez' : 'Chess skill radar chart'}
      </title>
      <desc id={descId}>{summaryText}</desc>

      {[25, 50, 75, 100].map((lvl) => {
        const pts = axes.map((_, i) => getPt(i, lvl).join(',')).join(' ');
        return (
          <polygon
            key={lvl}
            points={pts}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="1.2"
          />
        );
      })}

      {axes.map((a, i) => {
        const [x, y] = getPt(i, 100);
        const [lx, ly] = getPt(i, 128);
        return (
          <g key={a.label}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text
              x={lx}
              y={ly - 4}
              fill="var(--text-secondary)"
              fontSize="10.5"
              fontWeight="700"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {a.label}
            </text>
            <text
              x={lx}
              y={ly + 10}
              fill="var(--text-accent)"
              fontSize="10"
              fontWeight="700"
              fontFamily="var(--font-mono)"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {a.val}
            </text>
          </g>
        );
      })}

      <polygon
        points={dataPoints}
        fill="rgba(78, 128, 105, 0.24)"
        stroke="var(--text-accent)"
        strokeWidth="2.4"
      />

      {axes.map((a, i) => {
        const [x, y] = getPt(i, a.val);
        return (
          <circle
            key={`dot-${i}`}
            cx={x}
            cy={y}
            r="4.5"
            fill="var(--accent-coral)"
            stroke="var(--bg-surface)"
            strokeWidth="1.5"
          />
        );
      })}
    </svg>
  );
};
