import React, { useState } from 'react';
import type { BotAccentToken, BotProfile, BotTier } from '../data/bots/types';

export interface BotAvatarProps {
  bot: Pick<
    BotProfile,
    'id' | 'name' | 'initials' | 'tier' | 'accentToken' | 'avatarUrl'
  >;
  /** Rendered width and height in CSS pixels (default 48). */
  size?: number;
  /** When true, hides the avatar from assistive tech (use when adjacent text already names the bot). */
  decorative?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

interface AccentPalette {
  ring: string;
  surface: string;
  text: string;
  emblem: string;
}

const ACCENT_PALETTES: Record<BotAccentToken, AccentPalette> = {
  forest: {
    ring: 'var(--accent-forest, var(--accent-primary))',
    surface: 'var(--bg-elevated, var(--bg-surface-subtle))',
    text: 'var(--text-accent)',
    emblem: 'var(--accent-forest, var(--accent-primary))',
  },
  gold: {
    ring: 'var(--accent-gold)',
    surface: 'var(--bg-elevated, var(--bg-surface-subtle))',
    text: 'var(--text-gold)',
    emblem: 'var(--accent-gold)',
  },
  coral: {
    ring: 'var(--accent-coral)',
    surface: 'var(--bg-elevated, var(--bg-surface-subtle))',
    text: 'var(--text-coral)',
    emblem: 'var(--accent-coral)',
  },
};

function renderTierEmblem(tier: BotTier, color: string): React.ReactNode {
  switch (tier) {
    case 'salon':
      // Single refined diamond ornament at crest
      return (
        <polygon
          points="24,6.5 26.2,9 24,11.5 21.8,9"
          fill={color}
          opacity="0.9"
        />
      );
    case 'club':
      // Twin club pips flanking crest
      return (
        <g fill={color} opacity="0.9">
          <circle cx="20.5" cy="9" r="1.5" />
          <circle cx="27.5" cy="9" r="1.5" />
          <rect x="23" y="8.2" width="2" height="1.6" rx="0.6" />
        </g>
      );
    case 'strategist':
      // Crisp tactical chevron crest
      return (
        <path
          d="M19.5 10.5 L24 6.8 L28.5 10.5"
          fill="none"
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.92"
        />
      );
    case 'master':
      // Minimal three-point Olympiad crown emblem
      return (
        <path
          d="M18.5 11 L19.6 7.4 L22.2 9.4 L24 6.4 L25.8 9.4 L28.4 7.4 L29.5 11 Z"
          fill={color}
          opacity="0.95"
        />
      );
  }
}

/**
 * Accessible monogram and era-emblem SVG avatar for personality bots,
 * with lazy-loaded image support and automatic monogram fallback.
 */
export const BotAvatar: React.FC<BotAvatarProps> = ({
  bot,
  size = 48,
  decorative = false,
  className = '',
  style,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const palette = ACCENT_PALETTES[bot.accentToken] ?? ACCENT_PALETTES.forest;
  const showImage = Boolean(bot.avatarUrl && failedUrl !== bot.avatarUrl);
  const safeInitials = (bot.initials || bot.name.slice(0, 2)).slice(0, 3).toUpperCase();

  const containerStyle: React.CSSProperties = {
    width: size,
    height: size,
    minWidth: size,
    minHeight: size,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    flexShrink: 0,
    background: palette.surface,
    ...style,
  };

  if (showImage && bot.avatarUrl) {
    return (
      <span
        className={`eq-bot-avatar ${className}`.trim()}
        style={{
          ...containerStyle,
          border: `2px solid ${palette.ring}`,
        }}
        aria-hidden={decorative ? true : undefined}
      >
        <img
          src={bot.avatarUrl}
          alt={decorative ? '' : bot.name}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(bot.avatarUrl ?? null)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      </span>
    );
  }

  return (
    <span
      className={`eq-bot-avatar ${className}`.trim()}
      style={containerStyle}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : bot.name}
      aria-hidden={decorative ? true : undefined}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        focusable="false"
        aria-hidden="true"
        style={{ display: 'block', width: '100%', height: '100%' }}
      >
        {/* Base medallion surface */}
        <circle cx="24" cy="24" r="23" fill={palette.surface} />
        {/* Outer semantic accent ring */}
        <circle
          cx="24"
          cy="24"
          r="21.5"
          fill="none"
          stroke={palette.ring}
          strokeWidth="2.2"
        />
        {/* Inner engraved hairline ring */}
        <circle
          cx="24"
          cy="24"
          r="18.2"
          fill="none"
          stroke={palette.ring}
          strokeWidth="0.75"
          strokeDasharray="2.5 2.5"
          opacity="0.55"
        />
        {/* Tier crest micro-emblem */}
        {renderTierEmblem(bot.tier, palette.emblem)}
        {/* Crisp centered monogram (max weight 700 per Fontsource bundle) */}
        <text
          x="24"
          y="29.5"
          textAnchor="middle"
          fill={palette.text}
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: safeInitials.length > 2 ? '12.5px' : '15px',
            fontWeight: 700,
            letterSpacing: '0.04em',
          }}
        >
          {safeInitials}
        </text>
        {/* Subtle bottom balance bar */}
        <line
          x1="18.5"
          y1="36.5"
          x2="29.5"
          y2="36.5"
          stroke={palette.ring}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    </span>
  );
};
