import React from 'react';
import type { Locale, PlayerSkills } from '../core/storage/types';

interface RadarChartProps {
  skills: PlayerSkills;
  locale: Locale;
}

export const RadarChart: React.FC<RadarChartProps> = ({ skills, locale }) => {
  const es = locale === 'es';
  const axes = [
    { label: es ? 'Táctica' : 'Tactics', val: skills.tactics },
    { label: es ? 'Aperturas' : 'Openings', val: skills.openings },
    { label: es ? 'Finales' : 'Endgames', val: skills.endgames },
    { label: es ? 'Precisión' : 'Precision', val: skills.precision },
    { label: es ? 'Visión' : 'Vision', val: skills.vision },
  ];

  const cx = 140;
  const cy = 126;
  const rMax = 82;

  const getPt = (idx: number, pct: number): [number, number] => {
    const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
    const r = (Math.max(10, Math.min(100, pct)) / 100) * rMax;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const dataPoints = axes.map((a, i) => getPt(i, a.val).join(',')).join(' ');

  return (
    <svg
      viewBox="0 0 280 248"
      style={{ width: '100%', maxWidth: 290, margin: '0 auto', display: 'block' }}
      role="img"
      aria-label={es ? 'Radar de habilidades' : 'Skill radar chart'}
    >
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
        const [lx, ly] = getPt(i, 124);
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
              y={ly}
              fill="var(--text-secondary)"
              fontSize="10.5"
              fontWeight="700"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {a.label}
            </text>
          </g>
        );
      })}
      <polygon
        points={dataPoints}
        fill="rgba(54, 89, 73, 0.24)"
        stroke="var(--eq-forest-600)"
        strokeWidth="2.5"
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
