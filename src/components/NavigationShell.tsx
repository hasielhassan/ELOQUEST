import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Cpu,
  Download,
  Flame,
  Globe,
  Home,
  Moon,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import brandIcon from '../assets/brand-icon.png';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import {
  getPlayerTier,
  getXpProgressInLevel,
  isProvisionalRating,
} from '../core/training/RatingEngine';
import type { AppRoute, BoardThemeId } from '../core/storage/types';
import { getRouteHref, useApp } from '../state/AppContext';
import { LegalModal, type LegalTab } from './LegalModal';

interface NavigationShellProps {
  children: React.ReactNode;
}

const BOARD_THEME_KEYS: Record<BoardThemeId, TranslationKey> = {
  forest: 'boardThemeForest',
  walnut: 'boardThemeWalnut',
  slate: 'boardThemeSlate',
  obsidian: 'boardThemeObsidian',
};

function isUnmodifiedLeftClick(e: React.MouseEvent<HTMLAnchorElement>): boolean {
  return !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);
}

export const NavigationShell: React.FC<NavigationShellProps> = ({ children }) => {
  const {
    user,
    cloudUser,
    route,
    resolvedTheme,
    engineStatus,
    pwa,
    navigate,
    ensureEngineReady,
    toggleAppTheme,
    cycleBoardTheme,
    toggleSound,
    setLocale,
    triggerPwaInstall,
  } = useApp();

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );
  const [openPopoverRoute, setOpenPopoverRoute] = useState<AppRoute | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');

  const quickSettingsOpen = !isDesktop && openPopoverRoute === route;
  const closeQuickSettings = () => setOpenPopoverRoute(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (ev: MediaQueryListEvent) => {
      setIsDesktop(ev.matches);
      if (ev.matches) setOpenPopoverRoute(null);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!quickSettingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current &&
        target &&
        !popoverRef.current.contains(target) &&
        !popoverTriggerRef.current?.contains(target)
      ) {
        setOpenPopoverRoute(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopoverRoute(null);
        popoverTriggerRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [quickSettingsOpen]);

  const locale = user.locale;
  const es = locale === 'es';
  const xpInfo = getXpProgressInLevel(user.xp);
  const tier = getPlayerTier(user.elo, locale);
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
    mobileLabel: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'home',
      label: t(locale, 'navHome'),
      mobileLabel: t(locale, 'navHome'),
      icon: <Home size={20} aria-hidden="true" />,
    },
    {
      id: 'learn',
      label: t(locale, 'navLearn'),
      mobileLabel: t(locale, 'navLearn'),
      icon: <BookOpen size={20} aria-hidden="true" />,
    },
    {
      id: 'arena',
      label: t(locale, 'navArena'),
      mobileLabel: 'Arena',
      icon: <Swords size={20} aria-hidden="true" />,
    },
    {
      id: 'profile',
      label: t(locale, 'navProfile'),
      mobileLabel: es ? 'Perfil' : 'Profile',
      icon: <Trophy size={20} aria-hidden="true" />,
    },
  ];

  const engineBadgeColor =
    engineStatus === 'ready'
      ? 'var(--eq-best)'
      : engineStatus === 'loading'
        ? 'var(--eq-inaccuracy)'
        : engineStatus === 'idle'
          ? 'var(--text-accent)'
          : 'var(--text-danger)';

  const engineStatusLabel =
    engineStatus === 'ready'
      ? t(locale, 'stockfishReady')
      : engineStatus === 'loading'
        ? t(locale, 'stockfishLoading')
        : engineStatus === 'idle'
          ? t(locale, 'engineIdle')
          : t(locale, 'stockfishError');

  const eloTitle = provisional
    ? tf(locale, 'provisionalEloHint', { rd: user.ratingDeviation })
    : t(locale, 'eloRating');

  const privacyHref = es ? '/es/privacy' : '/privacy';
  const termsHref = es ? '/es/terms' : '/terms';

  const openLegal = (tab: LegalTab) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isUnmodifiedLeftClick(e)) return;
    e.preventDefault();
    closeQuickSettings();
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleNavClick = (targetRoute: AppRoute) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isUnmodifiedLeftClick(e)) return;
    e.preventDefault();
    navigate(targetRoute);
  };

  const boardThemeLabel = t(locale, BOARD_THEME_KEYS[user.boardTheme]);
  const themeToggleLabel =
    resolvedTheme === 'light'
      ? `${t(locale, 'toggleColorTheme')} (${t(locale, 'themeDark')})`
      : `${t(locale, 'toggleColorTheme')} (${t(locale, 'themeLight')})`;

  return (
    <div className="eq-app-shell">
      <a href="#eq-main-content" className="eq-skip-link">
        {t(locale, 'skipToContent')}
      </a>

      {/* ==================== DESKTOP SIDEBAR ==================== */}
      <aside className="eq-sidebar" aria-label={t(locale, 'mainNavigation')}>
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
            alt=""
            aria-hidden="true"
            width={44}
            height={44}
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
                fontWeight: 700,
                fontSize: '1.2rem',
                letterSpacing: '-0.03em',
                lineHeight: 1.05,
              }}
            >
              ELO<span style={{ color: 'var(--text-coral)' }}>QUEST</span>
            </div>
            <div className="eq-display-kicker" style={{ fontSize: '0.62rem', marginTop: 2 }}>
              {t(locale, 'brandSubtitle')}
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="eq-stack-sm" style={{ flex: 1 }} aria-label={t(locale, 'mainNavigation')}>
          {navItems.map((item) => {
            const active = route === item.id;
            return (
              <a
                key={item.id}
                id={`nav-desktop-${item.id}`}
                href={getRouteHref(item.id, locale)}
                className={`eq-sidebar-nav-btn ${active ? 'eq-sidebar-nav-btn--active' : ''}`}
                style={{ textDecoration: 'none' }}
                aria-current={active ? 'page' : undefined}
                onClick={handleNavClick(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        {/* Stockfish Engine Status Chip */}
        <div
          className="eq-card eq-card--subtle"
          style={{ padding: '10px 12px', marginBottom: 12 }}
        >
          <div className="eq-row-between" style={{ gap: 8 }}>
            <div className="eq-row" style={{ gap: 8, minWidth: 0 }}>
              <Cpu size={15} color={engineBadgeColor} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {engineStatusLabel}
              </span>
            </div>
            {engineStatus === 'error' && (
              <button
                type="button"
                onClick={() => void ensureEngineReady()}
                aria-label={t(locale, 'engineRetry')}
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  color: 'var(--text-accent)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  flexShrink: 0,
                }}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t(locale, 'engineRetry')}
              </button>
            )}
          </div>
        </div>

        {/* Sidebar Progress Card */}
        <div className="eq-card eq-card--forest" style={{ padding: 16, borderRadius: 22 }}>
          <div className="eq-row-between" style={{ marginBottom: 8 }}>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                opacity: 0.9,
              }}
            >
              {t(locale, 'levelShort')} {xpInfo.level} · {tier}
            </span>
            <span
              className="eq-row"
              style={{ gap: 3, fontSize: '0.78rem', fontWeight: 700, color: 'var(--eq-gold-400)' }}
              title={t(locale, 'dailyStreak')}
            >
              <Flame size={14} aria-hidden="true" /> {user.streak}d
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
            <span style={{ opacity: 0.85 }}>{user.xp} XP</span>
            <span
              className="eq-mono"
              style={{ fontWeight: 700, color: 'var(--eq-gold-400)' }}
              title={eloTitle}
            >
              Elo {user.elo}
              {provisional ? '?' : ''}
            </span>
          </div>
        </div>

        {/* Subtle Crawlable Legal Footer */}
        <div
          className="eq-row"
          style={{
            gap: 12,
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-subtle)',
            justifyContent: 'center',
            fontSize: '0.72rem',
          }}
        >
          <a
            href={privacyHref}
            onClick={openLegal('privacy')}
            style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
          >
            {t(locale, 'profilePrivacyPolicy')}
          </a>
          <span aria-hidden="true" style={{ color: 'var(--border-subtle)' }}>
            ·
          </span>
          <a
            href={termsHref}
            onClick={openLegal('terms')}
            style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
          >
            {t(locale, 'profileTermsOfService')}
          </a>
        </div>
      </aside>

      {/* ==================== MAIN CONTENT COLUMN ==================== */}
      <div className="eq-main-column eq-main-column--with-sidebar">
        {/* Top Bar */}
        <header className="eq-topbar">
          <a
            href={getRouteHref('profile', locale)}
            onClick={handleNavClick('profile')}
            className="eq-row eq-topbar-profile"
            aria-label={`${user.name} · ${t(locale, 'navProfile')}`}
            style={{
              gap: 10,
              textAlign: 'left',
              textDecoration: 'none',
              color: 'inherit',
              flex: '1 1 auto',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: 'var(--accent-primary)',
                color: 'var(--text-on-hero)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.82rem',
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div className="eq-topbar-profile-text">
              <div
                className="eq-row"
                style={{
                  gap: 5,
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  lineHeight: 1.15,
                  minWidth: 0,
                }}
              >
                <span className="eq-topbar-profile-name">{user.name}</span>
                {cloudUser && isDesktop && (
                  <span
                    className="eq-mono"
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: 'var(--bg-forest-subtle)',
                      color: 'var(--text-accent)',
                      flexShrink: 0,
                    }}
                  >
                    #{cloudUser.tag}
                  </span>
                )}
              </div>
              <div
                className="eq-topbar-profile-name"
                style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}
              >
                {tier}
              </div>
            </div>
          </a>

          {/* Gamification & Utility Controls */}
          <div
            className="eq-topbar-actions"
            style={{ gap: isDesktop ? 8 : 5 }}
          >
            <div
              className="eq-badge eq-badge--gold eq-mono"
              style={!isDesktop ? { padding: '4px 7px', fontSize: '0.7rem' } : undefined}
              title={t(locale, 'dailyStreak')}
              aria-label={`${t(locale, 'dailyStreak')}: ${user.streak}`}
            >
              <Flame size={13} aria-hidden="true" />
              {user.streak}
            </div>

            <div
              className="eq-badge eq-badge--forest eq-mono"
              style={!isDesktop ? { padding: '4px 7px', fontSize: '0.7rem' } : undefined}
              title={eloTitle}
              aria-label={`${t(locale, 'eloRating')}: ${user.elo}`}
            >
              <Zap size={13} aria-hidden="true" />
              {user.elo}
              {provisional ? '?' : ''}
            </div>

            {isDesktop && (
              <>
                {/* Language switcher EN / ES */}
                <button
                  type="button"
                  id="lang-toggle-btn"
                  className="eq-icon-circle eq-icon-circle--sm"
                  style={{ fontSize: '0.7rem', fontWeight: 700 }}
                  onClick={() => setLocale(locale === 'en' ? 'es' : 'en')}
                  title={t(locale, 'switchLanguage')}
                  aria-label={t(locale, 'switchLanguage')}
                >
                  {locale.toUpperCase()}
                </button>

                <button
                  type="button"
                  id="board-theme-btn"
                  className="eq-icon-circle eq-icon-circle--sm"
                  onClick={cycleBoardTheme}
                  title={`${t(locale, 'boardThemeLabel')}: ${boardThemeLabel}`}
                  aria-label={`${t(locale, 'boardThemeLabel')}: ${boardThemeLabel}`}
                >
                  <Palette size={16} aria-hidden="true" />
                </button>
              </>
            )}

            <button
              type="button"
              id="app-theme-btn"
              className="eq-icon-circle eq-icon-circle--sm"
              onClick={toggleAppTheme}
              title={themeToggleLabel}
              aria-label={themeToggleLabel}
            >
              {resolvedTheme === 'light' ? (
                <Moon size={16} aria-hidden="true" />
              ) : (
                <Sun size={16} aria-hidden="true" />
              )}
            </button>

            {isDesktop && (
              <button
                type="button"
                id="sound-toggle-btn"
                className="eq-icon-circle eq-icon-circle--sm"
                onClick={toggleSound}
                title={user.soundEnabled ? t(locale, 'soundOn') : t(locale, 'soundOff')}
                aria-label={t(locale, 'toggleSound')}
                aria-pressed={user.soundEnabled}
              >
                {user.soundEnabled ? (
                  <Volume2 size={16} aria-hidden="true" />
                ) : (
                  <VolumeX size={16} aria-hidden="true" />
                )}
              </button>
            )}

            {isDesktop && !pwa.isInstalled && (
              <button
                type="button"
                id="header-install-btn"
                className="eq-icon-circle eq-icon-circle--sm"
                onClick={() => void triggerPwaInstall()}
                title={t(locale, 'installApp')}
                aria-label={t(locale, 'installApp')}
              >
                <Download size={16} aria-hidden="true" />
              </button>
            )}

            {!isDesktop && (
              <>
                <button
                  ref={popoverTriggerRef}
                  type="button"
                  id="mobile-quick-settings-btn"
                  className={`eq-icon-circle eq-icon-circle--sm ${
                    quickSettingsOpen ? 'eq-icon-circle--active' : ''
                  }`}
                  onClick={() =>
                    setOpenPopoverRoute((prev) => (prev === route ? null : route))
                  }
                  aria-label={t(locale, 'quickSettings')}
                  aria-expanded={quickSettingsOpen}
                  aria-controls="eq-quick-settings-popover"
                  aria-haspopup="true"
                >
                  <SlidersHorizontal size={16} aria-hidden="true" />
                </button>

                {quickSettingsOpen && (
                  <div
                    ref={popoverRef}
                    id="eq-quick-settings-popover"
                    className="eq-topbar-popover eq-animate-pop"
                    role="region"
                    aria-label={t(locale, 'quickSettings')}
                  >
                    {/* Mobile XP / Level Parity Summary */}
                    <div
                      className="eq-card eq-card--subtle"
                      style={{ padding: '10px 12px', borderRadius: 14 }}
                    >
                      <div
                        className="eq-row-between"
                        style={{ fontSize: '0.76rem', fontWeight: 700, marginBottom: 6 }}
                      >
                        <span style={{ color: 'var(--text-accent)' }}>
                          {t(locale, 'levelShort')} {xpInfo.level} · {tier}
                        </span>
                        <span className="eq-mono" style={{ color: 'var(--text-muted)' }}>
                          {user.xp} XP
                        </span>
                      </div>
                      <div className="eq-progress-track">
                        <div
                          className="eq-progress-fill"
                          style={{ width: `${xpInfo.percent}%` }}
                        />
                      </div>
                      <div
                        className="eq-row-between"
                        style={{ marginTop: 8, fontSize: '0.72rem', color: 'var(--text-secondary)' }}
                      >
                        <span className="eq-row" style={{ gap: 6 }}>
                          <Cpu size={13} color={engineBadgeColor} aria-hidden="true" />
                          {engineStatusLabel}
                        </span>
                        {engineStatus === 'error' && (
                          <button
                            type="button"
                            onClick={() => void ensureEngineReady()}
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: 'var(--text-accent)',
                            }}
                          >
                            {t(locale, 'engineRetry')}
                          </button>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      id="lang-toggle-btn"
                      className="eq-topbar-popover-item"
                      onClick={() => setLocale(locale === 'en' ? 'es' : 'en')}
                    >
                      <span className="eq-row" style={{ gap: 8 }}>
                        <Globe size={16} aria-hidden="true" />
                        {t(locale, 'languageLabel')}
                      </span>
                      <span className="eq-badge eq-badge--forest eq-mono">
                        {locale.toUpperCase()}
                      </span>
                    </button>

                    <button
                      type="button"
                      id="board-theme-btn"
                      className="eq-topbar-popover-item"
                      onClick={cycleBoardTheme}
                    >
                      <span className="eq-row" style={{ gap: 8 }}>
                        <Palette size={16} aria-hidden="true" />
                        {t(locale, 'boardThemeLabel')}
                      </span>
                      <span className="eq-badge eq-badge--forest">{boardThemeLabel}</span>
                    </button>

                    <button
                      type="button"
                      id="sound-toggle-btn"
                      className="eq-topbar-popover-item"
                      onClick={toggleSound}
                      aria-pressed={user.soundEnabled}
                    >
                      <span className="eq-row" style={{ gap: 8 }}>
                        {user.soundEnabled ? (
                          <Volume2 size={16} aria-hidden="true" />
                        ) : (
                          <VolumeX size={16} aria-hidden="true" />
                        )}
                        {t(locale, 'soundLabel')}
                      </span>
                      <span
                        className={`eq-badge ${
                          user.soundEnabled ? 'eq-badge--forest' : 'eq-badge--coral'
                        }`}
                      >
                        {user.soundEnabled ? t(locale, 'soundOn') : t(locale, 'soundOff')}
                      </span>
                    </button>

                    {!pwa.isInstalled && (
                      <button
                        type="button"
                        id="header-install-btn"
                        className="eq-topbar-popover-item"
                        onClick={() => {
                          setOpenPopoverRoute(null);
                          void triggerPwaInstall();
                        }}
                      >
                        <span className="eq-row" style={{ gap: 8 }}>
                          <Download size={16} aria-hidden="true" />
                          {t(locale, 'installApp')}
                        </span>
                        <span className="eq-badge eq-badge--coral">PWA</span>
                      </button>
                    )}

                    <div
                      className="eq-row"
                      style={{
                        gap: 6,
                        justifyContent: 'center',
                        paddingTop: 4,
                        borderTop: '1px solid var(--border-subtle)',
                        fontSize: '0.74rem',
                      }}
                    >
                      <a
                        href={privacyHref}
                        onClick={openLegal('privacy')}
                        className="eq-footer-link"
                        style={{ textDecoration: 'none' }}
                      >
                        {t(locale, 'profilePrivacyPolicy')}
                      </a>
                      <span aria-hidden="true" style={{ color: 'var(--border-subtle)' }}>
                        ·
                      </span>
                      <a
                        href={termsHref}
                        onClick={openLegal('terms')}
                        className="eq-footer-link"
                        style={{ textDecoration: 'none' }}
                      >
                        {t(locale, 'profileTermsOfService')}
                      </a>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </header>

        <main className="eq-content" id="eq-main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      {/* ==================== MOBILE LABELED BOTTOM NAV ==================== */}
      <nav className="eq-bottom-nav" aria-label={t(locale, 'mobileNavigation')}>
        {navItems.map((item) => {
          const active = route === item.id;
          return (
            <a
              key={item.id}
              id={`nav-mobile-${item.id}`}
              href={getRouteHref(item.id, locale)}
              className={`eq-bottom-nav-item ${active ? 'eq-bottom-nav-item--active' : ''}`}
              style={{
                textDecoration: 'none',
                flex: '1 1 0',
                minWidth: 0,
                textAlign: 'center',
              }}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={handleNavClick(item.id)}
            >
              {item.icon}
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: '100%',
                }}
              >
                {item.mobileLabel}
              </span>
            </a>
          );
        })}
      </nav>

      <LegalModal
        open={legalOpen}
        initialTab={legalTab}
        locale={locale}
        onClose={() => setLegalOpen(false)}
      />
    </div>
  );
};
