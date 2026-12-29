import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  FileUp,
  Globe,
  Microscope,
  Radio,
  Search,
  Swords,
  Trash2,
  User,
  WifiOff,
} from 'lucide-react';
import {
  CURATED_NOTABLE_PLAYERS,
  fetchBroadcastRoundPgn,
  fetchLichessBroadcasts,
  fetchLichessStudyPgn,
  fetchLichessUserGames,
  getLichessRateLimitRemainingMs,
  LichessRateLimitError,
  parseMultiPgn,
  searchLichessPlayers,
  type LichessBroadcastSummary,
  type LichessPlayerSuggestion,
  type StudyGameRecord,
} from '../core/cloud/LichessService';
import { t, tf } from '../core/i18n/translations';
import { idbClearStore, idbGetAll, idbPut } from '../core/storage/IndexedDbStore';
import type { Locale } from '../core/storage/types';
import { MASTER_CLASSICS } from '../data/masterClassics';

export interface LichessGameBrowserProps {
  locale: Locale;
  isOnline: boolean;
  onLoadGame: (game: StudyGameRecord) => void;
  onBranchGame: (game: StudyGameRecord) => void;
}

type BrowserTab = 'classics' | 'players' | 'broadcasts' | 'import';

const MAX_PGN_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

export const LichessGameBrowser: React.FC<LichessGameBrowserProps> = ({
  locale,
  isOnline,
  onLoadGame,
  onBranchGame,
}) => {
  const classicsFilterId = useId();
  const playerInputId = useId();
  const studyInputId = useId();
  const pgnFileInputId = useId();

  const [tab, setTab] = useState<BrowserTab>('classics');

  // Classics tab state (100% offline)
  const [classicsQuery, setClassicsQuery] = useState<string>('');

  // Lichess Players tab state (strictly user-initiated)
  const [playerQuery, setPlayerQuery] = useState<string>('');
  const [suggestions, setSuggestions] = useState<LichessPlayerSuggestion[]>([]);
  const [playerGames, setPlayerGames] = useState<StudyGameRecord[]>([]);
  const [activePlayerLabel, setActivePlayerLabel] = useState<string>('');
  const [playersLoading, setPlayersLoading] = useState<boolean>(false);
  const [playersError, setPlayersError] = useState<string | null>(null);
  const playerAbortRef = useRef<AbortController | null>(null);
  const suggestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Broadcasts & Studies tab state (strictly user-initiated)
  const [broadcasts, setBroadcasts] = useState<LichessBroadcastSummary[]>([]);
  const [broadcastGames, setBroadcastGames] = useState<StudyGameRecord[]>([]);
  const [activeBroadcastLabel, setActiveBroadcastLabel] = useState<string>('');
  const [broadcastsLoading, setBroadcastsLoading] = useState<boolean>(false);
  const [broadcastsError, setBroadcastsError] = useState<string | null>(null);
  const [studyInput, setStudyInput] = useState<string>('');
  const [studyGames, setStudyGames] = useState<StudyGameRecord[]>([]);
  const [studyLoading, setStudyLoading] = useState<boolean>(false);
  const [studyError, setStudyError] = useState<string | null>(null);
  const broadcastAbortRef = useRef<AbortController | null>(null);

  // Local .pgn Import tab state (IndexedDB persisted)
  const [importedGames, setImportedGames] = useState<StudyGameRecord[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanup active network requests on unmount
  useEffect(() => {
    return () => {
      playerAbortRef.current?.abort();
      broadcastAbortRef.current?.abort();
      if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    };
  }, []);

  // Load locally saved PGN imports from IndexedDB when opening the Import tab
  useEffect(() => {
    if (tab !== 'import') return;
    let active = true;
    void idbGetAll<StudyGameRecord>('games').then((stored) => {
      if (!active) return;
      const valid = stored.filter(
        (item): item is StudyGameRecord =>
          Boolean(item && typeof item.id === 'string' && typeof item.pgn === 'string'),
      );
      setImportedGames(valid);
    });
    return () => {
      active = false;
    };
  }, [tab]);

  const formatNetworkError = useCallback(
    (err: unknown, fallbackKey: 'browserFetchError' | 'browserStudyError'): string => {
      if (err instanceof LichessRateLimitError) {
        const seconds = Math.max(1, Math.ceil(err.retryAfterMs / 1000));
        return tf(locale, 'browserRateLimitNotice', { seconds });
      }
      const remaining = getLichessRateLimitRemainingMs();
      if (remaining > 0) {
        return tf(locale, 'browserRateLimitNotice', {
          seconds: Math.max(1, Math.ceil(remaining / 1000)),
        });
      }
      if (!isOnline) {
        return t(locale, 'browserOfflineNotice');
      }
      return t(locale, fallbackKey);
    },
    [isOnline, locale],
  );

  // Filtered offline classics
  const filteredClassics = useMemo(() => {
    const q = classicsQuery.trim().toLowerCase();
    if (!q) return MASTER_CLASSICS;
    return MASTER_CLASSICS.filter((g) => {
      const note = locale === 'es' ? (g.noteEs ?? g.noteEn ?? '') : (g.noteEn ?? g.noteEs ?? '');
      return (
        g.white.toLowerCase().includes(q) ||
        g.black.toLowerCase().includes(q) ||
        g.event.toLowerCase().includes(q) ||
        (g.eco ?? '').toLowerCase().includes(q) ||
        (g.openingName ?? '').toLowerCase().includes(q) ||
        String(g.year ?? g.date).includes(q) ||
        note.toLowerCase().includes(q)
      );
    });
  }, [classicsQuery, locale]);

  // User-initiated autocomplete while typing >= 3 characters
  const handlePlayerInputChange = (nextVal: string) => {
    setPlayerQuery(nextVal);
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    const trimmed = nextVal.trim();
    if (!isOnline || trimmed.length < 3) {
      setSuggestions([]);
      return;
    }
    suggestTimerRef.current = setTimeout(() => {
      void searchLichessPlayers(trimmed)
        .then((list) => setSuggestions(list.slice(0, 6)))
        .catch(() => setSuggestions([]));
    }, 320);
  };

  const handleFetchPlayerGames = async (username: string, displayLabel?: string) => {
    const clean = username.trim();
    if (!clean) return;
    if (!isOnline) {
      setPlayersError(t(locale, 'browserOfflineNotice'));
      return;
    }

    playerAbortRef.current?.abort();
    const controller = new AbortController();
    playerAbortRef.current = controller;

    setSuggestions([]);
    setPlayersLoading(true);
    setPlayersError(null);
    setActivePlayerLabel(displayLabel || clean);
    try {
      const games = await fetchLichessUserGames(clean, {
        max: 12,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setPlayerGames(games);
      if (games.length === 0) {
        setPlayersError(t(locale, 'browserNoGamesFound'));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setPlayerGames([]);
      setPlayersError(formatNetworkError(err, 'browserFetchError'));
    } finally {
      if (playerAbortRef.current === controller) {
        setPlayersLoading(false);
      }
    }
  };

  const handleLoadBroadcasts = async () => {
    if (!isOnline) {
      setBroadcastsError(t(locale, 'browserOfflineNotice'));
      return;
    }
    broadcastAbortRef.current?.abort();
    const controller = new AbortController();
    broadcastAbortRef.current = controller;

    setBroadcastsLoading(true);
    setBroadcastsError(null);
    try {
      const list = await fetchLichessBroadcasts(controller.signal);
      if (controller.signal.aborted) return;
      setBroadcasts(list.slice(0, 8));
      if (list.length === 0) {
        setBroadcastsError(t(locale, 'browserNoGamesFound'));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setBroadcastsError(formatNetworkError(err, 'browserFetchError'));
    } finally {
      if (broadcastAbortRef.current === controller) {
        setBroadcastsLoading(false);
      }
    }
  };

  const handleLoadBroadcastRound = async (roundId: string, label: string) => {
    if (!isOnline) {
      setBroadcastsError(t(locale, 'browserOfflineNotice'));
      return;
    }
    broadcastAbortRef.current?.abort();
    const controller = new AbortController();
    broadcastAbortRef.current = controller;

    setBroadcastsLoading(true);
    setBroadcastsError(null);
    setActiveBroadcastLabel(label);
    try {
      const games = await fetchBroadcastRoundPgn(roundId, controller.signal);
      if (controller.signal.aborted) return;
      setBroadcastGames(games.slice(0, 20));
      if (games.length === 0) {
        setBroadcastsError(t(locale, 'browserNoGamesFound'));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setBroadcastGames([]);
      setBroadcastsError(formatNetworkError(err, 'browserFetchError'));
    } finally {
      if (broadcastAbortRef.current === controller) {
        setBroadcastsLoading(false);
      }
    }
  };

  const handleLoadStudy = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = studyInput.trim();
    if (!trimmed) return;
    if (!isOnline) {
      setStudyError(t(locale, 'browserOfflineNotice'));
      return;
    }
    setStudyLoading(true);
    setStudyError(null);
    try {
      const games = await fetchLichessStudyPgn(trimmed);
      setStudyGames(games.slice(0, 32));
      if (games.length === 0) {
        setStudyError(t(locale, 'browserNoGamesFound'));
      }
    } catch (err) {
      setStudyGames([]);
      setStudyError(formatNetworkError(err, 'browserStudyError'));
    } finally {
      setStudyLoading(false);
    }
  };

  const processPgnFile = async (file: File) => {
    setImportError(null);
    setImportStatus(null);
    if (file.size > MAX_PGN_FILE_BYTES) {
      setImportError(t(locale, 'browserPgnInvalidError'));
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseMultiPgn(text, 'pgn-import');
      if (parsed.length === 0) {
        setImportError(t(locale, 'browserPgnInvalidError'));
        return;
      }
      const timestamp = Date.now();
      const stamped = parsed.slice(0, 50).map((g, idx) => ({
        ...g,
        id: `pgn_${timestamp}_${idx}`,
      }));
      for (const game of stamped) {
        await idbPut('games', game.id, game);
      }
      const allStored = await idbGetAll<StudyGameRecord>('games');
      setImportedGames(allStored);
      setImportStatus(tf(locale, 'browserImportedToast', { count: stamped.length }));
    } catch {
      setImportError(t(locale, 'browserPgnInvalidError'));
    }
  };

  const handleClearImported = async () => {
    await idbClearStore('games');
    setImportedGames([]);
    setImportStatus(null);
  };

  const renderGameRow = (game: StudyGameRecord) => {
    const note = locale === 'es' ? (game.noteEs ?? game.noteEn) : (game.noteEn ?? game.noteEs);
    const whiteLabel = game.whiteElo ? `${game.white} (${game.whiteElo})` : game.white;
    const blackLabel = game.blackElo ? `${game.black} (${game.blackElo})` : game.black;

    return (
      <div key={game.id} className="eq-browser-game-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
              {whiteLabel} vs {blackLabel}
            </strong>
            <span className="eq-badge eq-badge--forest eq-mono" style={{ fontSize: '0.7rem' }}>
              {game.result}
            </span>
            {game.eco && (
              <span className="eq-badge eq-badge--gold eq-mono" style={{ fontSize: '0.7rem' }}>
                {game.eco}
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
            {game.event}
            {game.year ? ` · ${game.year}` : game.date && game.date !== '????.??.??' ? ` · ${game.date}` : ''}
            {game.movesSan.length > 0
              ? ` · ${tf(locale, 'browserMovesCount', { count: Math.ceil(game.movesSan.length / 2) })}`
              : ''}
          </div>
          {note && (
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.4,
              }}
            >
              {note}
            </p>
          )}
        </div>

        <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={() => onLoadGame(game)}
          >
            <Microscope size={14} aria-hidden="true" />
            {t(locale, 'browserOpenInLab')}
          </button>
          <button
            type="button"
            className="eq-btn eq-btn--coral eq-btn--sm"
            onClick={() => onBranchGame(game)}
          >
            <Swords size={14} aria-hidden="true" />
            {t(locale, 'browserBranchVsBot')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="eq-lichess-browser eq-stack-sm" style={{ gap: 12 }}>
      {/* Browser Tabs */}
      <div
        className="eq-scroll-pills"
        role="tablist"
        aria-label={t(locale, 'browserTitle')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'classics'}
          className={`eq-pill ${tab === 'classics' ? 'eq-pill--active' : ''}`}
          onClick={() => setTab('classics')}
        >
          <BookOpen size={14} aria-hidden="true" />
          {t(locale, 'browserTabClassics')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'players'}
          className={`eq-pill ${tab === 'players' ? 'eq-pill--active' : ''}`}
          onClick={() => setTab('players')}
        >
          <User size={14} aria-hidden="true" />
          {t(locale, 'browserTabPlayers')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'broadcasts'}
          className={`eq-pill ${tab === 'broadcasts' ? 'eq-pill--active' : ''}`}
          onClick={() => setTab('broadcasts')}
        >
          <Radio size={14} aria-hidden="true" />
          {t(locale, 'browserTabBroadcasts')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'import'}
          className={`eq-pill ${tab === 'import' ? 'eq-pill--active' : ''}`}
          onClick={() => setTab('import')}
        >
          <FileUp size={14} aria-hidden="true" />
          {t(locale, 'browserTabImport')}
        </button>
      </div>

      {/* Offline banner when on online tabs */}
      {!isOnline && (tab === 'players' || tab === 'broadcasts') && (
        <div
          role="status"
          className="eq-card eq-card--subtle eq-row"
          style={{
            padding: 12,
            gap: 8,
            background: 'var(--bg-warning-subtle)',
            color: 'var(--text-warning)',
            fontSize: '0.82rem',
          }}
        >
          <WifiOff size={15} aria-hidden="true" />
          <span>{t(locale, 'browserOfflineNotice')}</span>
        </div>
      )}

      {/* TAB 1: CLASSICS (OFFLINE) */}
      {tab === 'classics' && (
        <div className="eq-stack-sm" style={{ gap: 10 }}>
          <div className="eq-bot-search-wrap">
            <label htmlFor={classicsFilterId} className="eq-sr-only">
              {t(locale, 'browserClassicsFilterLabel')}
            </label>
            <Search size={15} className="eq-bot-search-icon" aria-hidden="true" />
            <input
              id={classicsFilterId}
              type="search"
              className="eq-input eq-bot-search-input"
              value={classicsQuery}
              onChange={(e) => setClassicsQuery(e.target.value)}
              placeholder={t(locale, 'browserClassicsFilterPlaceholder')}
            />
          </div>

          <div className="eq-browser-list">
            {filteredClassics.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', padding: 12 }}>
                {t(locale, 'browserClassicsEmpty')}
              </div>
            ) : (
              filteredClassics.map(renderGameRow)
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LICHESS PLAYERS */}
      {tab === 'players' && (
        <div className="eq-stack-sm" style={{ gap: 10 }}>
          <form
            className="eq-row"
            style={{ gap: 8, flexWrap: 'wrap' }}
            onSubmit={(e) => {
              e.preventDefault();
              void handleFetchPlayerGames(playerQuery);
            }}
          >
            <label htmlFor={playerInputId} className="eq-sr-only">
              {t(locale, 'browserPlayerSearchLabel')}
            </label>
            <input
              id={playerInputId}
              type="text"
              className="eq-input eq-browser-input"
              style={{ flex: 1, minWidth: 200 }}
              value={playerQuery}
              onChange={(e) => handlePlayerInputChange(e.target.value)}
              placeholder={t(locale, 'browserPlayerSearchPlaceholder')}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="submit"
              className="eq-btn eq-btn--primary eq-btn--sm"
              disabled={!isOnline || playersLoading || playerQuery.trim().length < 2}
            >
              <Search size={14} aria-hidden="true" />
              {t(locale, 'browserPlayerSearchBtn')}
            </button>
          </form>

          {suggestions.length > 0 && (
            <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="eq-pill"
                  style={{ fontSize: '0.78rem', padding: '6px 11px' }}
                  onClick={() => {
                    setPlayerQuery(s.name);
                    void handleFetchPlayerGames(s.name, s.title ? `${s.title} ${s.name}` : s.name);
                  }}
                >
                  {s.title ? <strong style={{ color: 'var(--text-gold)' }}>{s.title}</strong> : null}
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Curated Notable GMs Quick-Chips */}
          <div className="eq-stack-sm" style={{ gap: 6 }}>
            <span className="eq-display-kicker">{t(locale, 'browserNotableGmsLabel')}</span>
            <div className="eq-wrap-pills">
              {CURATED_NOTABLE_PLAYERS.map((player) => (
                <button
                  key={player.username}
                  type="button"
                  className="eq-pill"
                  disabled={!isOnline || playersLoading}
                  title={locale === 'es' ? player.taglineEs : player.taglineEn}
                  onClick={() => {
                    setPlayerQuery(player.username);
                    void handleFetchPlayerGames(
                      player.username,
                      player.title ? `${player.title} ${player.label}` : player.label,
                    );
                  }}
                >
                  {player.title && (
                    <span style={{ color: 'var(--text-gold)', fontWeight: 700 }}>
                      {player.title}
                    </span>
                  )}
                  <span>{player.label}</span>
                </button>
              ))}
            </div>
          </div>

          {playersLoading && (
            <div role="status" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {t(locale, 'browserLoading')}
            </div>
          )}

          {playersError && (
            <div
              role="alert"
              className="eq-card eq-card--subtle"
              style={{
                padding: 10,
                fontSize: '0.82rem',
                background: 'var(--bg-warning-subtle)',
                color: 'var(--text-warning)',
              }}
            >
              {playersError}
            </div>
          )}

          {playerGames.length > 0 && (
            <div className="eq-stack-sm" style={{ gap: 8 }}>
              <div className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                {activePlayerLabel}
              </div>
              <div className="eq-browser-list">{playerGames.map(renderGameRow)}</div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BROADCASTS & STUDIES */}
      {tab === 'broadcasts' && (
        <div className="eq-stack" style={{ gap: 14 }}>
          {/* OTB GM Broadcasts */}
          <div className="eq-stack-sm" style={{ gap: 8 }}>
            <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(locale, 'browserBroadcastsHint')}
              </span>
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                disabled={!isOnline || broadcastsLoading}
                onClick={() => void handleLoadBroadcasts()}
              >
                <Globe size={14} aria-hidden="true" />
                {t(locale, 'browserLoadBroadcastsBtn')}
              </button>
            </div>

            {broadcastsLoading && (
              <div role="status" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(locale, 'browserLoading')}
              </div>
            )}

            {broadcastsError && (
              <div
                role="alert"
                className="eq-card eq-card--subtle"
                style={{
                  padding: 10,
                  fontSize: '0.82rem',
                  background: 'var(--bg-warning-subtle)',
                  color: 'var(--text-warning)',
                }}
              >
                {broadcastsError}
              </div>
            )}

            {broadcasts.length > 0 && (
              <div className="eq-stack-sm" style={{ gap: 8 }}>
                {broadcasts.map((tour) => (
                  <div
                    key={tour.id}
                    className="eq-card eq-card--subtle eq-stack-sm"
                    style={{ padding: 12, gap: 6 }}
                  >
                    <strong style={{ fontSize: '0.86rem' }}>{tour.name}</strong>
                    <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {tour.rounds.slice(0, 6).map((round) => (
                        <button
                          key={round.id}
                          type="button"
                          className="eq-pill"
                          style={{ fontSize: '0.76rem', padding: '6px 10px' }}
                          disabled={!isOnline || broadcastsLoading}
                          onClick={() =>
                            void handleLoadBroadcastRound(round.id, `${tour.name} · ${round.name}`)
                          }
                        >
                          {round.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {broadcastGames.length > 0 && (
              <div className="eq-stack-sm" style={{ gap: 8 }}>
                <div className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                  {activeBroadcastLabel}
                </div>
                <div className="eq-browser-list">{broadcastGames.map(renderGameRow)}</div>
              </div>
            )}
          </div>

          {/* Lichess Study URL/ID Importer */}
          <div
            className="eq-stack-sm"
            style={{ gap: 8, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}
          >
            <label htmlFor={studyInputId} className="eq-display-kicker">
              {t(locale, 'browserStudyUrlLabel')}
            </label>
            <form
              className="eq-row"
              style={{ gap: 8, flexWrap: 'wrap' }}
              onSubmit={(e) => void handleLoadStudy(e)}
            >
              <input
                id={studyInputId}
                type="text"
                className="eq-input eq-browser-input"
                style={{ flex: 1, minWidth: 200 }}
                value={studyInput}
                onChange={(e) => setStudyInput(e.target.value)}
                placeholder={t(locale, 'browserStudyUrlPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="submit"
                className="eq-btn eq-btn--outline eq-btn--sm"
                disabled={!isOnline || studyLoading || studyInput.trim().length < 8}
              >
                <BookOpen size={14} aria-hidden="true" />
                {t(locale, 'browserLoadStudyBtn')}
              </button>
            </form>

            {studyLoading && (
              <div role="status" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(locale, 'browserLoading')}
              </div>
            )}

            {studyError && (
              <div
                role="alert"
                className="eq-card eq-card--subtle"
                style={{
                  padding: 10,
                  fontSize: '0.82rem',
                  background: 'var(--bg-danger-subtle)',
                  color: 'var(--text-danger)',
                }}
              >
                {studyError}
              </div>
            )}

            {studyGames.length > 0 && (
              <div className="eq-browser-list">{studyGames.map(renderGameRow)}</div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LOCAL .PGN IMPORT (INDEXEDDB) */}
      {tab === 'import' && (
        <div className="eq-stack-sm" style={{ gap: 10 }}>
          <div
            className={`eq-pgn-dropzone ${dragOver ? 'eq-pgn-dropzone--over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void processPgnFile(file);
            }}
          >
            <FileUp size={20} color="var(--text-accent)" aria-hidden="true" />
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {t(locale, 'browserPgnDropHint')}
            </p>
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={14} aria-hidden="true" />
              {t(locale, 'browserPgnUploadBtn')}
            </button>
            <label htmlFor={pgnFileInputId} className="eq-sr-only">
              {t(locale, 'browserPgnUploadLabel')}
            </label>
            <input
              id={pgnFileInputId}
              ref={fileInputRef}
              type="file"
              accept=".pgn,.txt"
              className="eq-sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void processPgnFile(file);
                e.target.value = '';
              }}
            />
          </div>

          {importStatus && (
            <div
              role="status"
              className="eq-card eq-card--subtle"
              style={{
                padding: 10,
                fontSize: '0.82rem',
                background: 'var(--bg-forest-subtle)',
                color: 'var(--text-accent)',
              }}
            >
              {importStatus}
            </div>
          )}

          {importError && (
            <div
              role="alert"
              className="eq-card eq-card--subtle"
              style={{
                padding: 10,
                fontSize: '0.82rem',
                background: 'var(--bg-danger-subtle)',
                color: 'var(--text-danger)',
              }}
            >
              {importError}
            </div>
          )}

          {importedGames.length > 0 && (
            <div className="eq-stack-sm" style={{ gap: 8 }}>
              <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="eq-display-kicker">
                  {tf(locale, 'browserPgnSavedCount', { count: importedGames.length })}
                </span>
                <button
                  type="button"
                  className="eq-btn eq-btn--ghost eq-btn--sm"
                  onClick={() => void handleClearImported()}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  {t(locale, 'browserClearImported')}
                </button>
              </div>
              <div className="eq-browser-list">{importedGames.map(renderGameRow)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
