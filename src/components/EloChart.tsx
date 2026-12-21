import React from 'react';

interface EloChartProps {
  values: number[];
  height?: number;
  strokeColor?: string;
}

export const EloChart: React.FC<EloChartProps> = ({
  values,
  height = 112,
  strokeColor = 'var(--eq-forest-600)',
}) => {
  const data = values.length >= 2 ? values : [values[0] ?? 800, values[0] ?? 800];
  const min = Math.min(...data) - 25;
  const max = Math.max(...data) + 25;
  const range = Math.max(1, max - min);

  const width = 320;
  const padX = 14;
  const padY = 14;

  const points = data.map((v, i) => {
    const x = padX + (i / (data.length - 1)) * (width - padX * 2);
    const y = height - padY - ((v - min) / range) * (height - padY * 2);
    return { x, y, v };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${padX},${height - padY} ${polyline} ${width - padX},${height - padY}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height, display: 'block' }}
      role="img"
      aria-label="ELO rating progression"
    >
      <defs>
        <linearGradient id="eq-elo-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent-coral)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--accent-coral)" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <polygon points={area} fill="url(#eq-elo-grad)" />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      {points.map((p, idx) => (
        <circle
          key={idx}
          cx={p.x}
          cy={p.y}
          r={idx === points.length - 1 ? 4.5 : 2.8}
          fill={idx === points.length - 1 ? 'var(--accent-coral)' : strokeColor}
        />
      ))}
    </svg>
  );
};
