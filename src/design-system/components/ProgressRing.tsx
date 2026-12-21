import React from 'react';
import { Award } from 'lucide-react';

interface ProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  accentColor?: string;
}

/**
 * Circular Score & Accuracy Ring inspired by Visual Reference 1.
 */
export const ProgressRing: React.FC<ProgressRingProps> = ({
  percent,
  size = 136,
  strokeWidth = 11,
  label,
  accentColor = 'var(--eq-gold-500)',
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      role="img"
      aria-label={`${clamped}% ${label || ''}`}
    >
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accentColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.7s var(--ease-out)' }}
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
        }}
      >
        <Award size={24} color="var(--eq-gold-500)" />
        <span
          className="eq-mono"
          style={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.1 }}
        >
          {clamped}%
        </span>
        {label && (
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--text-muted)',
            }}
          >
            {label}
          </span>
        )}
      </div>
    </div>
  );
};
