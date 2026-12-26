import React from 'react';
import { Clock } from 'lucide-react';
import { PIECE_UNICODE } from '../core/chess/pieces';
import type { PieceColor } from '../core/storage/types';

export interface PlayerStripProps {
  name: string;
  subtitle?: string;
  rating?: number | string | null;
  tag?: string | null;
  badgeText?: string | null;
  avatarText?: string;
  avatarColor?: PieceColor;
  connectionStatus?: 'connected' | 'offline' | null;
  captured: string[];
  advantage: number;
  /** Remaining clock time in milliseconds (preferred for precision / online clocks). */
  clockMs?: number | null;
  /** Remaining clock time in whole seconds (convenience alias for local/AI clocks). */
  clockSeconds?: number | null;
  /** Optional round-trip network latency in milliseconds for online matches. */
  latencyMs?: number | null;
  isTurn: boolean;
}

const LOW_CLOCK_THRESHOLD_MS = 20_000;

function formatPlayerClock(ms: number): string {
  const clampedMs = Math.max(0, ms);
  if (clampedMs < LOW_CLOCK_THRESHOLD_MS) {
    const tenthsTotal =
      clampedMs === 0 ? 0 : Math.min(199, Math.ceil(clampedMs / 100));
    const seconds = Math.floor(tenthsTotal / 10);
    const tenths = tenthsTotal % 10;
    return `0:${String(seconds).padStart(2, '0')}.${tenths}`;
  }
  const safeSeconds = Math.ceil(clampedMs / 1000);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getInitials(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'EQ';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function normalizePieceKey(piece: string): string {
  const trimmed = piece.trim();
  if (trimmed.length === 2) {
    return trimmed[1].toLowerCase();
  }
  return trimmed.toLowerCase();
}

/**
 * Shared Player Strip for Arena (AI / Local) and Online PvP matches.
 * Displays avatar/presence, name, rating/tag, captured pieces (lowercase PIECE_UNICODE),
 * material advantage, optional network latency pill, and active/low-time clock pill.
 */
export const PlayerStrip: React.FC<PlayerStripProps> = ({
  name,
  subtitle,
  rating = null,
  tag = null,
  badgeText = null,
  avatarText,
  avatarColor,
  connectionStatus = null,
  captured,
  advantage,
  clockMs = null,
  clockSeconds = null,
  latencyMs = null,
  isTurn,
}) => {
  const resolvedMs =
    clockMs !== null && clockMs !== undefined
      ? clockMs
      : clockSeconds !== null && clockSeconds !== undefined
        ? clockSeconds * 1000
        : null;

  const resolvedLatencyMs =
    typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0
      ? Math.round(latencyMs)
      : null;

  const isLowClock = resolvedMs !== null && resolvedMs < LOW_CLOCK_THRESHOLD_MS;
  const avatarLabel = avatarText || getInitials(name);

  return (
    <div
      className={`eq-player-strip ${isTurn ? 'eq-player-strip--active' : ''}`}
      data-active-turn={isTurn ? 'true' : 'false'}
    >
      <div className="eq-row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
        <div
          className={`eq-player-avatar ${
            avatarColor === 'w'
              ? 'eq-player-avatar--w'
              : avatarColor === 'b'
                ? 'eq-player-avatar--b'
                : ''
          }`}
          aria-hidden="true"
        >
          {avatarLabel}
          {connectionStatus && (
            <span
              className="eq-player-presence"
              style={{
                background:
                  connectionStatus === 'connected'
                    ? 'var(--eq-best)'
                    : 'var(--text-muted)',
              }}
              title={connectionStatus === 'connected' ? 'Connected' : 'Offline'}
            />
          )}
        </div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span
              style={{
                fontWeight: 700,
                fontSize: '0.92rem',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: '100%',
              }}
            >
              {name}
            </span>
            {tag && (
              <span className="eq-badge eq-badge--forest eq-mono" style={{ fontSize: '0.68rem' }}>
                #{tag}
              </span>
            )}
            {badgeText && (
              <span
                className="eq-badge"
                style={{
                  fontSize: '0.68rem',
                  background: 'var(--bg-surface-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {badgeText}
              </span>
            )}
            {rating !== null && rating !== undefined && (
              <span
                className="eq-mono"
                style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}
              >
                {rating}
              </span>
            )}
            {subtitle && (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {subtitle}
              </span>
            )}
            {resolvedLatencyMs !== null && (
              <span
                className="eq-badge eq-mono"
                style={{
                  fontSize: '0.68rem',
                  fontVariantNumeric: 'tabular-nums',
                  background:
                    resolvedLatencyMs < 120
                      ? 'var(--bg-forest-subtle)'
                      : resolvedLatencyMs <= 250
                        ? 'var(--bg-warning-subtle)'
                        : 'var(--bg-danger-subtle)',
                  color:
                    resolvedLatencyMs < 120
                      ? 'var(--text-accent)'
                      : resolvedLatencyMs <= 250
                        ? 'var(--text-warning)'
                        : 'var(--text-danger)',
                }}
                aria-label={`Ping ${resolvedLatencyMs} ms`}
                title={`Ping ${resolvedLatencyMs} ms`}
              >
                {resolvedLatencyMs} ms
              </span>
            )}
          </div>

          <div
            style={{
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
              minHeight: 18,
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 2,
              marginTop: 2,
            }}
            aria-label={
              advantage > 0 ? `Material advantage +${advantage}` : undefined
            }
          >
            {captured.slice(0, 15).map((p, idx) => {
              const glyph = PIECE_UNICODE[normalizePieceKey(p)] || '';
              return (
                <span key={`${p}-${idx}`} style={{ lineHeight: 1 }} aria-hidden="true">
                  {glyph}
                </span>
              );
            })}
            {advantage > 0 && (
              <span
                className="eq-mono"
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  marginLeft: 4,
                  color: 'var(--text-accent)',
                }}
              >
                +{advantage}
              </span>
            )}
          </div>
        </div>
      </div>

      {resolvedMs !== null && (
        <div
          className={`eq-clock-pill ${
            isLowClock
              ? 'eq-clock-pill--low'
              : isTurn
                ? 'eq-clock-pill--active'
                : ''
          }`}
          style={{ fontVariantNumeric: 'tabular-nums' }}
          aria-label={`Clock ${formatPlayerClock(resolvedMs)}`}
        >
          <Clock size={14} aria-hidden="true" />
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatPlayerClock(resolvedMs)}
          </span>
        </div>
      )}
    </div>
  );
};
