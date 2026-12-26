import React from 'react';
import { Award } from 'lucide-react';

interface ProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  accentColor?: string;
  onDark?: boolean;
}

/**
 * Circular Score & Accuracy Ring.
 */
export const ProgressRing: React.FC<ProgressRingProps> = ({
  percent,
  size = 136,
  strokeWidth = 11,
  label,
  accentColor = 'var(--eq-gold-500)',
  onDark = false,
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
      aria-label={`${clamped}%${label ? ` ${label}` : ''}`}
    >
      <svg
        width={size}
        height={size}
        style={{ transform: 'rotate(-90deg)' }}
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className={`eq-progress-ring-track ${onDark ? 'eq-progress-ring-track--on-dark' : ''}`}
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
        <Award size={24} color="var(--eq-gold-500)" aria-hidden="true" />
        <span
          className="eq-mono"
          style={{ fontSize: '1.25rem', fontWeight: 700, lineHeight: 1.1 }}
        >
          {clamped}%
        </span>
        {label && (
          <span
            className={`eq-progress-ring-label ${onDark ? 'eq-progress-ring-label--on-dark' : ''}`}
          >
            {label}
          </span>
        )}
      </div>
    </div>
  );
};
