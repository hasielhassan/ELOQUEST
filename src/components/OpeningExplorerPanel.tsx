import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Globe, Link2, LogOut, ShieldCheck, WifiOff } from 'lucide-react';
import { soundEngine } from '../core/audio/SoundEngine';
import {
  buildLichessPkceAuthorizeUrl,
  disconnectLichessAccount,
  getLichessAuthStatus,
  queryHybridOpeningExplorer,
  type LichessAuthStatus,
  type OpeningExplorerResult,
} from '../core/cloud/LichessExplorerService';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type { Locale } from '../core/storage/types';

export interface OpeningExplorerPanelProps {
  fen: string;
  locale: Locale;
  isOnline: boolean;
  onPlayMove?: (uci: string) => void;
}

type ExplorerTabMode = 'offline' | 'masters' | 'lichess';

const EXPLORER_TABS: ReadonlyArray<{ id: ExplorerTabMode; labelKey: TranslationKey }> = [
  { id: 'offline', labelKey: 'explorerTabOffline' },
  { id: 'masters', labelKey: 'explorerTabMasters' },
  { id: 'lichess', labelKey: 'explorerTabLichess' },
];

function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 10_000) return `${Math.round(count / 1_000)}k`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

export const OpeningExplorerPanel: React.FC<OpeningExplorerPanelProps> = ({
  fen,
  locale,
  isOnline,
  onPlayMove,
}) => {
  const [mode, setMode] = useState<ExplorerTabMode>('offline');
  const [result, setResult] = useState<OpeningExplorerResult | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string>('');
  const [authStatus, setAuthStatus] = useState<LichessAuthStatus>(() => getLichessAuthStatus());
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const queryKey = `${fen}|${mode}|${isOnline ? '1' : '0'}|${refreshTick}`;
  const loading = mode !== 'offline' && isOnline && resolvedKey !== queryKey;

  useEffect(() => {
    const syncAuth = () => {
      setAuthStatus(getLichessAuthStatus());
      setRefreshTick((n) => n + 1);
    };
    window.addEventListener('eloquest-lichess-auth-changed', syncAuth);
    window.addEventListener('storage', syncAuth);
    return () => {
      window.removeEventListener('eloquest-lichess-auth-changed', syncAuth);
      window.removeEventListener('storage', syncAuth);
    };
  }, []);

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let active = true;

    const wantsLive = mode !== 'offline' && isOnline;

    void queryHybridOpeningExplorer(fen, {
      mode: wantsLive ? 'live' : 'offline',
      db: mode === 'lichess' ? 'lichess' : 'masters',
      signal: controller.signal,
      onOfflineReady: (offlineData) => {
        if (!active || controller.signal.aborted) return;
        setResult(offlineData);
      },
    })
      .then((resolved) => {
        if (!active || controller.signal.aborted) return;
        setResult(resolved);
      })
      .finally(() => {
        if (active && !controller.signal.aborted) {
          setResolvedKey(queryKey);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [fen, mode, isOnline, queryKey]);

  const handleConnectLichess = useCallback(async () => {
    if (authBusy || typeof window === 'undefined') return;
    setAuthBusy(true);
    try {
      const redirectUri = `${window.location.origin}${window.location.pathname}`;
      const { url } = await buildLichessPkceAuthorizeUrl(redirectUri);
      window.location.assign(url);
    } catch {
      setAuthBusy(false);
    }
  }, [authBusy]);

  const handleDisconnectLichess = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await disconnectLichessAccount();
      setAuthStatus(getLichessAuthStatus());
      window.dispatchEvent(new Event('eloquest-lichess-auth-changed'));
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy]);

  const openingTitle = result?.opening
    ? `${result.opening.eco} ${locale === 'es' && result.opening.nameEs ? result.opening.nameEs : result.opening.name}`
    : null;

  const isLiveTab = mode !== 'offline';
  const showConnectPrompt =
    isLiveTab && (Boolean(result?.authRequired) || (!authStatus.connected && isOnline));

  return (
    <div
      className="eq-explorer-panel eq-card eq-stack-sm"
      role="region"
      aria-label={t(locale, 'explorerTitle')}
    >
      {/* Header */}
      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <BookOpen size={16} color="var(--text-accent)" aria-hidden="true" />
          <span className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
            {t(locale, 'explorerTitle')}
          </span>
          {result && result.total > 0 && (
            <span
              className="eq-badge eq-badge--forest eq-mono"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {tf(locale, 'explorerGamesCount', { count: formatCompactCount(result.total) })}
            </span>
          )}
        </div>

        {authStatus.connected && (
          <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className="eq-badge eq-badge--forest">
              <ShieldCheck size={12} aria-hidden="true" />
              {t(locale, 'explorerLichessConnected')}
            </span>
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              disabled={authBusy}
              onClick={() => void handleDisconnectLichess()}
            >
              <LogOut size={13} aria-hidden="true" />
              {t(locale, 'explorerDisconnectLichess')}
            </button>
          </div>
        )}
      </div>

      {/* Mode Tabs */}
      <div
        className="eq-scroll-pills"
        role="tablist"
        aria-label={t(locale, 'explorerTitle')}
      >
        {EXPLORER_TABS.map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`eq-pill ${active ? 'eq-pill--active' : ''}`}
              style={{ padding: '6px 12px', fontSize: '0.78rem' }}
              onClick={() => {
                setMode(tab.id);
                soundEngine.play('click');
              }}
            >
              {tab.id !== 'offline' && <Globe size={13} aria-hidden="true" />}
              {t(locale, tab.labelKey)}
            </button>
          );
        })}
      </div>

      {/* Detected Opening */}
      {openingTitle && (
        <div className="eq-explorer-opening-pill" aria-live="polite">
          <span className="eq-mono" style={{ fontWeight: 700, color: 'var(--text-accent)' }}>
            {result?.opening?.eco}
          </span>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {locale === 'es' && result?.opening?.nameEs
              ? result.opening.nameEs
              : result?.opening?.name}
          </span>
        </div>
      )}

      {/* Auth Required / PKCE Connect Callout */}
      {showConnectPrompt && (
        <div
          className="eq-card eq-card--subtle eq-row-between"
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 12px',
            gap: 10,
            flexWrap: 'wrap',
            background: result?.authRequired ? 'var(--bg-warning-subtle)' : 'var(--bg-surface-subtle)',
          }}
        >
          <span
            style={{
              fontSize: '0.8rem',
              color: result?.authRequired ? 'var(--text-warning)' : 'var(--text-secondary)',
              flex: 1,
              minWidth: 160,
            }}
          >
            {t(locale, 'explorerAuthRequired')}
          </span>
          <button
            type="button"
            className="eq-btn eq-btn--coral eq-btn--sm"
            disabled={authBusy || !isOnline}
            onClick={() => void handleConnectLichess()}
          >
            <Link2 size={14} aria-hidden="true" />
            {t(locale, 'explorerConnectLichess')}
          </button>
        </div>
      )}

      {/* Offline / Rate-Limit Status Notice */}
      {isLiveTab && !isOnline && (
        <div
          role="status"
          className="eq-card eq-card--subtle eq-row"
          style={{
            padding: '8px 12px',
            gap: 8,
            fontSize: '0.78rem',
            background: 'var(--bg-warning-subtle)',
            color: 'var(--text-warning)',
          }}
        >
          <WifiOff size={14} aria-hidden="true" />
          <span>{t(locale, 'explorerOfflineFallback')}</span>
        </div>
      )}

      {isLiveTab && isOnline && result?.rateLimited && (
        <div
          role="status"
          className="eq-card eq-card--subtle"
          style={{
            padding: '8px 12px',
            fontSize: '0.78rem',
            background: 'var(--bg-warning-subtle)',
            color: 'var(--text-warning)',
          }}
        >
          {tf(locale, 'explorerRateLimited', {
            seconds: Math.max(1, Math.ceil((result.retryAfterMs ?? 60_000) / 1000)),
          })}
        </div>
      )}

      {isLiveTab &&
        isOnline &&
        result?.offlineFallback &&
        !result.authRequired &&
        !result.rateLimited && (
          <div
            role="status"
            style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}
          >
            {t(locale, 'explorerOfflineFallback')}
          </div>
        )}

      {/* Candidate Moves List */}
      {loading && (!result || result.moves.length === 0) ? (
        <div role="status" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          {t(locale, 'explorerLoading')}
        </div>
      ) : result && result.moves.length > 0 ? (
        <div className="eq-explorer-table" aria-live="polite">
          <div className="eq-explorer-head" aria-hidden="true">
            <span>{t(locale, 'explorerMoveCol')}</span>
            <span>{t(locale, 'explorerGamesCol')}</span>
            <span>{t(locale, 'explorerWdlCol')}</span>
          </div>
          <div className="eq-explorer-list">
            {result.moves.slice(0, 10).map((move) => {
              const whitePct = Math.round(move.whitePct);
              const drawPct = Math.round(move.drawPct);
              const blackPct = Math.max(0, 100 - whitePct - drawPct);
              return (
                <button
                  key={move.uci}
                  type="button"
                  className="eq-explorer-move-row"
                  aria-label={tf(locale, 'explorerPlayMoveAria', {
                    san: move.san,
                    games: formatCompactCount(move.total),
                    white: whitePct,
                    draw: drawPct,
                    black: blackPct,
                  })}
                  onClick={() => onPlayMove?.(move.uci)}
                >
                  <span className="eq-explorer-move-san eq-mono">{move.san}</span>
                  <span className="eq-explorer-move-count eq-mono">
                    {formatCompactCount(move.total)}
                  </span>
                  <span className="eq-wdl-wrap">
                    <span className="eq-wdl-bar" aria-hidden="true">
                      {whitePct > 0 && (
                        <span
                          className="eq-wdl-seg eq-wdl-seg--white"
                          style={{ width: `${whitePct}%` }}
                        />
                      )}
                      {drawPct > 0 && (
                        <span
                          className="eq-wdl-seg eq-wdl-seg--draw"
                          style={{ width: `${drawPct}%` }}
                        />
                      )}
                      {blackPct > 0 && (
                        <span
                          className="eq-wdl-seg eq-wdl-seg--black"
                          style={{ width: `${blackPct}%` }}
                        />
                      )}
                    </span>
                    <span className="eq-wdl-legend eq-mono" aria-hidden="true">
                      <span>{whitePct}%</span>
                      <span>{drawPct}%</span>
                      <span>{blackPct}%</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          className="eq-card eq-card--subtle"
          style={{ padding: '12px 14px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}
        >
          {t(locale, 'explorerNoMoves')}
        </div>
      )}
    </div>
  );
};
