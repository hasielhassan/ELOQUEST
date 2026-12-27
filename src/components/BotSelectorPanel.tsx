import React, { useId, useMemo, useState } from 'react';
import { EyeOff, Search, Sparkles, Volume2, X } from 'lucide-react';
import { soundEngine } from '../core/audio/SoundEngine';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type { Locale } from '../core/storage/types';
import { BOT_TIERS, HISTORICAL_BOTS } from '../data/bots/historicalBots';
import type { BotProfile, BotTier } from '../data/bots/types';
import { BotAvatar } from './BotAvatar';

export interface BotSelectorPanelProps {
  selectedBotId: string;
  locale: Locale;
  onSelectBot: (bot: BotProfile) => void;
  /** Optional seasonal or event-limited bot packs appended cleanly to the roster. */
  extraBots?: readonly BotProfile[];
  /** Quick 1-click handler offered when a blindfold-capable bot (e.g. Ray Charles) is active. */
  onEnableBlindfoldVoice?: () => void;
  blindfoldVoiceActive?: boolean;
}

const TIER_LABEL_KEY: Record<BotTier, TranslationKey> = {
  salon: 'botsTierSalon',
  club: 'botsTierClub',
  strategist: 'botsTierStrategist',
  master: 'botsTierMaster',
};

export const BotSelectorPanel: React.FC<BotSelectorPanelProps> = ({
  selectedBotId,
  locale,
  onSelectBot,
  extraBots,
  onEnableBlindfoldVoice,
  blindfoldVoiceActive = false,
}) => {
  const searchInputId = useId();
  const [activeTier, setActiveTier] = useState<BotTier | 'all'>('all');
  const [query, setQuery] = useState<string>('');

  const allBots = useMemo<readonly BotProfile[]>(() => {
    if (!extraBots || extraBots.length === 0) return HISTORICAL_BOTS;
    const seen = new Set(HISTORICAL_BOTS.map((b) => b.id));
    const merged = [...HISTORICAL_BOTS];
    for (const bot of extraBots) {
      if (!seen.has(bot.id)) {
        seen.add(bot.id);
        merged.push(bot);
      }
    }
    return merged;
  }, [extraBots]);

  const selectedBot = useMemo(
    () => allBots.find((b) => b.id === selectedBotId) ?? allBots[0],
    [allBots, selectedBotId],
  );

  const filteredBots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allBots.filter((bot) => {
      if (activeTier !== 'all' && bot.tier !== activeTier) return false;
      if (!q) return true;
      const copy = bot.copy[locale];
      return (
        bot.name.toLowerCase().includes(q) ||
        bot.era.toLowerCase().includes(q) ||
        copy.tagline.toLowerCase().includes(q) ||
        copy.bio.toLowerCase().includes(q) ||
        String(bot.estimatedElo).includes(q)
      );
    });
  }, [allBots, activeTier, query, locale]);

  const activeTierMeta =
    activeTier === 'all' ? null : BOT_TIERS.find((tier) => tier.id === activeTier) ?? null;

  const selectedCopy = selectedBot.copy[locale];
  const sampleQuote = selectedCopy.openingLines[0] ?? selectedCopy.tagline;

  return (
    <div className="eq-stack-sm" style={{ gap: 12 }}>
      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="eq-display-kicker">{t(locale, 'botsSectionTitle')}</div>
        <span className="eq-badge eq-badge--forest eq-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {filteredBots.length} / {allBots.length}
        </span>
      </div>

      {/* Tier Filter Tabs */}
      <div
        className="eq-scroll-pills"
        role="tablist"
        aria-label={t(locale, 'botsSectionTitle')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTier === 'all'}
          className={`eq-pill ${activeTier === 'all' ? 'eq-pill--active' : ''}`}
          onClick={() => {
            setActiveTier('all');
            soundEngine.play('click');
          }}
        >
          {t(locale, 'botsAllTiers')}
        </button>
        {BOT_TIERS.map((tier) => {
          const isSelected = activeTier === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`eq-pill ${isSelected ? 'eq-pill--active' : ''}`}
              onClick={() => {
                setActiveTier(tier.id);
                soundEngine.play('click');
              }}
            >
              <span>{t(locale, TIER_LABEL_KEY[tier.id])}</span>
              <span
                className="eq-mono"
                style={{ fontSize: '0.72rem', opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}
              >
                {tier.eloRange[0]}–{tier.eloRange[1]}
              </span>
            </button>
          );
        })}
      </div>

      {activeTierMeta && (
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          {activeTierMeta.description[locale]}
        </p>
      )}

      {/* Search Bar */}
      <div className="eq-bot-search-wrap">
        <label htmlFor={searchInputId} className="eq-sr-only">
          {t(locale, 'botsSearchLabel')}
        </label>
        <Search size={15} className="eq-bot-search-icon" aria-hidden="true" />
        <input
          id={searchInputId}
          type="search"
          className="eq-input eq-bot-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(locale, 'botsSearchPlaceholder')}
          autoComplete="off"
          spellCheck={false}
        />
        {query.trim().length > 0 && (
          <button
            type="button"
            className="eq-bot-search-clear"
            aria-label={t(locale, 'botsClearSearch')}
            onClick={() => setQuery('')}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Selected Bot Spotlight Card */}
      <div className="eq-bot-spotlight" aria-live="polite">
        <div className="eq-row" style={{ gap: 12, alignItems: 'flex-start' }}>
          <BotAvatar bot={selectedBot} size={52} decorative />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
                  {selectedBot.name}
                </strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {selectedBot.era}
                </span>
              </div>
              <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span
                  className="eq-badge eq-badge--forest eq-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {tf(locale, 'botsEloBadge', { elo: selectedBot.estimatedElo })}
                </span>
                {selectedBot.supportsBlindfold && (
                  <span className="eq-badge eq-badge--gold">
                    <EyeOff size={12} aria-hidden="true" />
                    {t(locale, 'botsBlindfoldReady')}
                  </span>
                )}
              </div>
            </div>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '0.82rem',
                fontWeight: 600,
                color: 'var(--text-accent)',
              }}
            >
              {selectedCopy.tagline}
            </p>
            <p
              style={{
                margin: '6px 0 0',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              {selectedCopy.bio}
            </p>
          </div>
        </div>

        <blockquote className="eq-bot-dialogue">
          <Sparkles size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>“{sampleQuote}”</span>
        </blockquote>

        {selectedBot.supportsBlindfold && onEnableBlindfoldVoice && (
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`eq-pill ${blindfoldVoiceActive ? 'eq-pill--active' : ''}`}
              aria-pressed={blindfoldVoiceActive}
              onClick={onEnableBlindfoldVoice}
            >
              <Volume2 size={14} aria-hidden="true" />
              {blindfoldVoiceActive
                ? t(locale, 'botsBlindfoldVoiceActive')
                : t(locale, 'botsEnableBlindfoldVoice')}
            </button>
          </div>
        )}
      </div>

      {/* Responsive Bot Roster Grid */}
      {filteredBots.length === 0 ? (
        <div
          className="eq-card eq-card--subtle"
          style={{ padding: 16, textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-secondary)' }}
        >
          {t(locale, 'botsEmptySearch')}
        </div>
      ) : (
        <div
          className="eq-bot-grid"
          role="group"
          aria-label={t(locale, 'botsSectionTitle')}
        >
          {filteredBots.map((bot) => {
            const isSelected = bot.id === selectedBot.id;
            const botCopy = bot.copy[locale];
            return (
              <button
                key={bot.id}
                type="button"
                aria-pressed={isSelected}
                className={`eq-bot-card ${isSelected ? 'eq-bot-card--selected' : ''}`}
                onClick={() => {
                  onSelectBot(bot);
                  soundEngine.play('click');
                }}
              >
                <div className="eq-row" style={{ gap: 10, alignItems: 'center', width: '100%' }}>
                  <BotAvatar bot={bot} size={42} decorative />
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div className="eq-bot-card-name">{bot.name}</div>
                    <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      <span className="eq-bot-card-elo eq-mono">
                        {tf(locale, 'botsEloBadge', { elo: bot.estimatedElo })}
                      </span>
                      <span className="eq-bot-card-era">{bot.era}</span>
                    </div>
                  </div>
                </div>
                <div className="eq-bot-card-tagline">{botCopy.tagline}</div>
                {bot.supportsBlindfold && (
                  <span className="eq-bot-card-blindfold-tag">
                    <EyeOff size={11} aria-hidden="true" />
                    {t(locale, 'botsBlindfoldReady')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
