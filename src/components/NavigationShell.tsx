import React from 'react';
import {
  BookOpen,
  Cpu,
  Download,
  Flame,
  Home,
  Moon,
  Palette,
  Sun,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import brandIcon from '../assets/brand-icon.png';
import { t } from '../core/i18n/translations';
import {
  getPlayerTier,
  getXpProgressInLevel,
  isProvisionalRating,
} from '../core/training/RatingEngine';
import type { AppRoute } from '../core/storage/types';
import { useApp } from '../state/AppContext';

interface NavigationShellProps {
  children: React.ReactNode;
}

export const NavigationShell: React.FC<NavigationShellProps> = ({ children }) => {
  const {
    user,
    cloudUser,
    route,
    engineStatus,
    pwa,
    navigate,
    toggleAppTheme,
    cycleBoardTheme,
    toggleSound,
    setLocale,
    triggerPwaInstall,
  } = useApp();

  const xpInfo = getXpProgressInLevel(user.xp);
  const tier = getPlayerTier(user.elo, user.locale);
  const provisional = isProvisionalRating(user.ratingDeviation, user.gamesPlayed);
  const initials =
    user.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'EQ';

  const navItems: Array<{
    id: AppRoute;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'home', label: t(user.locale, 'navHome'), icon: <Home size={20} /> },
    { id: 'learn', label: t(user.locale, 'navLearn'), icon: <BookOpen size={20} /> },
    { id: 'arena', label: t(user.locale, 'navArena'), icon: <Swords size={20} /> },
    { id: 'profile', label: t(user.locale, 'navProfile'), icon: <Trophy size={20} /> },
  ];

  const engineBadgeColor =
    engineStatus === 'ready'
      ? 'var(--eq-best)'
      : engineStatus === 'loading'
        ? 'var(--eq-inaccuracy)'
        : 'var(--eq-blunder)';

  return (
    <div className="eq-app-shell">
      {/* ==================== DESKTOP SIDEBAR ==================== */}
      <aside className="eq-sidebar" aria-label="Main navigation">
        {/* Brand Lockup */}
        <div
          className="eq-row"
          style={{
            gap: 12,
            paddingBottom: 20,
            marginBottom: 18,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <img
            src={brandIcon}
            alt="ELOQUEST emblem"
            style={{
              width: 44,
              height: 44,
              borderRadius: 13,
              objectFit: 'cover',
              boxShadow: 'var(--shadow-sm)',
            }}
          />
          <div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: '1.2rem',
                letterSpacing: '-0.03em',
                lineHeight: 1.05,
              }}
            >
              ELO<span style={{ color: 'var(--accent-coral)' }}>QUEST</span>
            </div>
            <div className="eq-display-kicker" style={{ fontSize: '0.62rem', marginTop: 2 }}>
              {t(user.locale, 'brandSubtitle')}
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="eq-stack-sm" style={{ flex: 1 }}>
          {navItems.map((item) => (
            <button
              key={item.id}
              id={`nav-desktop-${item.id}`}
              type="button"
              className={`eq-sidebar-nav-btn ${
                route === item.id ? 'eq-sidebar-nav-btn--active' : ''
              }`}
              onClick={() => navigate(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Stockfish Engine Status Chip */}
        <div
          className="eq-card eq-card--subtle"
          style={{ padding: '10px 12px', marginBottom: 12 }}
        >
          <div className="eq-row" style={{ gap: 8 }}>
            <Cpu size={15} color={engineBadgeColor} />
            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              {engineStatus === 'ready'
                ? t(user.locale, 'stockfishReady')
                : engineStatus === 'loading'
                  ? t(user.locale, 'stockfishLoading')
                  : t(user.locale, 'stockfishError')}
            </span>
          </div>
        </div>

        {/* Sidebar Progress Card */}
        <div
          className="eq-card eq-card--forest"
          style={{ padding: 16, borderRadius: 22 }}
        >
          <div className="eq-row-between" style={{ marginBottom: 8 }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase' }}>
              LVL {xpInfo.level} · {tier}
            </span>
            <span
              className="eq-row"
              style={{ gap: 3, fontSize: '0.78rem', fontWeight: 800, color: 'var(--eq-gold-400)' }}
            >
              <Flame size={14} /> {user.streak}d
            </span>
          </div>
          <div
            className="eq-progress-track"
            style={{ background: 'rgba(255,255,255,0.18)', marginBottom: 8 }}
          >
            <div
              className="eq-progress-fill"
              style={{ width: `${xpInfo.percent}%`, background: 'var(--accent-coral)' }}
            />
          </div>
          <div className="eq-row-between" style={{ fontSize: '0.76rem' }}>
            <span style={{ opacity: 0.82 }}>{user.xp} XP</span>
            <span
              className="eq-mono"
              style={{ fontWeight: 800, color: 'var(--eq-gold-400)' }}
              title={
                provisional
                  ? user.locale === 'es'
                    ? `ELO provisional (±${user.ratingDeviation}) — juega 5 partidas vs Stockfish para afinar`
                    : `Provisional ELO (±${user.ratingDeviation}) — play 5 Stockfish games to lock in`
                  : 'ELO Rating'
              }
            >
              ELO {user.elo}
              {provisional ? '?' : ''}
            </span>
          </div>
        </div>
      </aside>

      {/* ==================== MAIN CONTENT COLUMN ==================== */}
      <div className="eq-main-column eq-main-column--with-sidebar">
        {/* Top Bar (Inspired by Reference 2 & 3 user header) */}
        <header className="eq-topbar">
          <button
            type="button"
            className="eq-row"
            onClick={() => navigate('profile')}
            style={{ gap: 10, textAlign: 'left' }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: '50%',
                background: 'var(--eq-forest-700)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '0.84rem',
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div>
              <div className="eq-row" style={{ gap: 5, fontWeight: 700, fontSize: '0.9rem', lineHeight: 1.15 }}>
                <span>{user.name}</span>
                {cloudUser && (
                  <span
                    className="eq-mono"
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: 'var(--eq-forest-100)',
                      color: 'var(--eq-forest-800)',
                    }}
                  >
                    #{cloudUser.tag}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {tier}
              </div>
            </div>
          </button>

          {/* Compact Gamification & Utility Controls */}
          <div className="eq-row" style={{ gap: 8 }}>
            <div
              className="eq-badge eq-badge--gold eq-mono"
              title={user.locale === 'es' ? 'Racha diaria' : 'Daily streak'}
            >
              <Flame size={13} />
              {user.streak}
            </div>

            <div
              className="eq-badge eq-badge--forest eq-mono"
              title={
                provisional
                  ? user.locale === 'es'
                    ? `ELO provisional (±${user.ratingDeviation})`
                    : `Provisional ELO (±${user.ratingDeviation})`
                  : 'ELO Rating'
              }
            >
              <Zap size={13} />
              {user.elo}
              {provisional ? '?' : ''}
            </div>

            {/* Language switcher EN / ES */}
            <button
              type="button"
              id="lang-toggle-btn"
              className="eq-icon-circle eq-icon-circle--sm"
              style={{ fontSize: '0.7rem', fontWeight: 800 }}
              onClick={() => setLocale(user.locale === 'en' ? 'es' : 'en')}
              title="Switch language (EN / ES)"
              aria-label="Switch language"
            >
              {user.locale.toUpperCase()}
            </button>

            <button
              type="button"
              id="board-theme-btn"
              className="eq-icon-circle eq-icon-circle--sm"
              onClick={cycleBoardTheme}
              title={user.locale === 'es' ? 'Tema de tablero' : 'Board theme'}
              aria-label="Cycle board theme"
            >
              <Palette size={16} />
            </button>

            <button
              type="button"
              id="app-theme-btn"
              className="eq-icon-circle eq-icon-circle--sm"
              onClick={toggleAppTheme}
              title={user.appTheme === 'light' ? 'Dark Mode' : 'Light Mode'}
              aria-label="Toggle color theme"
            >
              {user.appTheme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <button
              type="button"
              id="sound-toggle-btn"
              className="eq-icon-circle eq-icon-circle--sm"
              onClick={toggleSound}
              title="Toggle sound"
              aria-label="Toggle sound"
            >
              {user.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>

            {!pwa.isInstalled && (
              <button
                type="button"
                id="header-install-btn"
                className="eq-icon-circle eq-icon-circle--sm eq-icon-circle--active"
                onClick={() => void triggerPwaInstall()}
                title={t(user.locale, 'installApp')}
                aria-label={t(user.locale, 'installApp')}
              >
                <Download size={16} />
              </button>
            )}
          </div>
        </header>

        <main className="eq-content">{children}</main>
      </div>

      {/* ==================== MOBILE CIRCULAR BOTTOM NAV (Refs 2 & 3) ==================== */}
      <nav className="eq-bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const active = route === item.id;
          return (
            <button
              key={item.id}
              id={`nav-mobile-${item.id}`}
              type="button"
              className={`eq-icon-circle ${active ? 'eq-icon-circle--active' : ''}`}
              onClick={() => navigate(item.id)}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
            >
              {item.icon}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
