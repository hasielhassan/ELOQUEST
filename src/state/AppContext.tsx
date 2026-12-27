import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { coachLlmService } from '../core/ai/CoachLlmService';
import { webGpuLlmProvider } from '../core/ai/WebGpuLlmProvider';
import { workersAiCoachProvider } from '../core/ai/WorkersAiCoachProvider';
import { kokoroTtsProvider } from '../core/audio/KokoroTtsProvider';
import { soundEngine } from '../core/audio/SoundEngine';
import {
  DEFAULT_VOICE_RATE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  webSpeechEngine,
} from '../core/audio/WebSpeechEngine';
import {
  cloudService,
  type CloudConfig,
  type CloudPlayerProfile,
} from '../core/cloud/CloudService';
import {
  completeLichessPkceCallback,
  LICHESS_PKCE_PENDING_KEY,
} from '../core/cloud/LichessExplorerService';
import { maiaPriorProvider } from '../core/engine/MaiaPriorProvider';
import {
  stockfishService,
  type EngineStatus,
} from '../core/engine/StockfishService';
import { t, tf } from '../core/i18n/translations';
import { pwaManager, type PwaState } from '../core/pwa/PwaManager';
import {
  createDefaultState,
  exportUserStateJson,
  loadUserState,
  parseImportedStateJson,
  saveUserState,
} from '../core/storage/Persistence';
import type {
  AppRoute,
  AppTheme,
  BoardThemeId,
  GameRecord,
  Locale,
  MethodologyId,
  UserState,
  VoiceVerbosity,
} from '../core/storage/types';
import {
  DEFAULT_GLICKO2_VOLATILITY,
  updateSingleMatchGlicko2,
} from '../core/training/Glicko2';
import {
  getLevelFromXp,
  updateRatingDeviationAfterGame,
} from '../core/training/RatingEngine';
import { reviewSrsCard } from '../core/training/SrsScheduler';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'xp' | 'level' | 'error';
}

export interface ArenaLaunchIntent {
  tab?: 'setup' | 'ai' | 'friend' | 'online' | 'rush' | 'analysis';
  pgn?: string;
  fen?: string;
  reviewGameId?: string;
  roomCode?: string;
  startFen?: string;
  initialMoves?: string[];
  sourceLabel?: string;
  unratedPractice?: boolean;
  botId?: string;
  playerColor?: 'w' | 'b';
}

export interface LearnLaunchIntent {
  nodeId?: string;
  puzzleId?: string;
  srsOnly?: boolean;
}

interface AppContextValue {
  user: UserState;
  route: AppRoute;
  resolvedTheme: 'light' | 'dark';
  engineStatus: EngineStatus;
  pwa: PwaState;
  toasts: ToastMessage[];
  arenaIntent: ArenaLaunchIntent | null;
  learnIntent: LearnLaunchIntent | null;
  installGuideOpen: boolean;
  cloudConfig: CloudConfig | null;
  cloudUser: CloudPlayerProfile | null;
  cloudLoading: boolean;
  cloudSyncing: boolean;
  cloudSyncNote: string | null;
  nameConflictSuggested: boolean;
  googleSignInModalOpen: boolean;
  dismissNameConflict: () => void;
  setInstallGuideOpen: (open: boolean) => void;
  clearArenaIntent: () => void;
  clearLearnIntent: () => void;
  navigate: (route: AppRoute) => void;
  openArenaWithIntent: (intent: ArenaLaunchIntent) => void;
  openLearnWithIntent: (intent: LearnLaunchIntent) => void;
  ensureEngineReady: () => Promise<void>;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  updateUser: (updater: (prev: UserState) => UserState) => void;
  addXp: (amount: number, reason?: string) => void;
  adjustElo: (delta: number) => void;
  updatePuzzleRating: (
    puzzleRating: number,
    puzzleRd: number,
    solved: boolean,
  ) => { rating: number; delta: number };
  setPremoveEnabled: (enabled: boolean) => void;
  setVoiceVerbosity: (verbosity: VoiceVerbosity) => void;
  setVoiceRate: (rate: number) => void;
  setBlindfoldMode: (enabled: boolean) => void;
  setSelectedBotId: (botId: string) => void;
  setCoachLlmEnabled: (enabled: boolean) => void;
  setMaiaPriorEnabled: (enabled: boolean) => void;
  setWebGpuLlmEnabled: (enabled: boolean) => void;
  setKokoroTtsEnabled: (enabled: boolean) => void;
  setWorkersAiSummaryEnabled: (enabled: boolean) => void;
  markLessonCompleted: (lessonId: string, xpBonus?: number) => void;
  recordPuzzleResult: (puzzleId: string, mistakes: number) => void;
  recordGameResult: (record: GameRecord) => void;
  setLocale: (locale: Locale) => void;
  toggleAppTheme: () => void;
  setAppTheme: (theme: AppTheme) => void;
  setBoardTheme: (theme: BoardThemeId) => void;
  cycleBoardTheme: () => void;
  toggleSound: () => void;
  setMethodology: (id: MethodologyId) => void;
  resetOnboarding: () => void;
  resetAllData: () => void;
  exportBackup: () => string;
  importBackup: (raw: string) => boolean;
  triggerPwaInstall: () => Promise<void>;
  startGoogleSignIn: () => void;
  closeGoogleSignIn: () => void;
  completeGoogleSignIn: (credential: string) => Promise<{ ok: boolean; error?: string }>;
  refreshCloudSession: () => Promise<CloudPlayerProfile | null>;
  updateCloudDisplayName: (displayName: string) => Promise<{ ok: boolean; error?: string }>;
  syncCloudCheckin: (silent?: boolean) => Promise<boolean>;
  logoutCloud: () => Promise<void>;
  deleteCloudAccount: () => Promise<boolean>;
}

const VALID_ROUTES: readonly AppRoute[] = ['home', 'learn', 'arena', 'profile'];
const LIGHT_THEME_COLOR = '#f4f7f5';
const DARK_THEME_COLOR = '#0f1814';

function getBasePrefix(): string {
  const raw = import.meta.env.BASE_URL || '/';
  if (raw === '/' || raw === './') return '';
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

/**
 * Returns a clean History API href for a given route and locale (for <a href> navigation links).
 */
export function getRouteHref(route: AppRoute, locale: Locale = 'en'): string {
  const base = getBasePrefix();
  const localePrefix = locale === 'es' ? '/es' : '';
  if (route === 'home') {
    return `${base}${localePrefix}/`;
  }
  return `${base}${localePrefix}/${route}`;
}

/**
 * Returns a clean History API href for an online multiplayer room invite.
 */
export function getPlayRoomHref(roomCode: string, locale: Locale = 'en'): string {
  const base = getBasePrefix();
  const localePrefix = locale === 'es' ? '/es' : '';
  const cleanCode = roomCode.trim().toUpperCase();
  return `${base}${localePrefix}/play/${encodeURIComponent(cleanCode)}`;
}

interface ParsedLocation {
  route: AppRoute;
  roomCode: string | null;
  urlLocale: Locale | null;
  fromLegacyHash: boolean;
}

function parseBrowserLocation(): ParsedLocation {
  if (typeof window === 'undefined') {
    return { route: 'home', roomCode: null, urlLocale: null, fromLegacyHash: false };
  }

  // 1. Backwards-compatible legacy hash URL shim (#/home, #/learn, #/arena?room=XXXXXX, etc.)
  const hash = window.location.hash;
  if (hash.startsWith('#/')) {
    const raw = hash.replace(/^#\/?/, '');
    const [pathPart, queryPart] = raw.split('?');
    const params = new URLSearchParams(queryPart ?? '');
    const cleaned = pathPart.replace(/\/+$/, '') as AppRoute;
    const room = params.get('room')?.trim().toUpperCase() || null;
    if (cleaned === 'arena' && room) {
      return { route: 'arena', roomCode: room, urlLocale: null, fromLegacyHash: true };
    }
    return {
      route: VALID_ROUTES.includes(cleaned) ? cleaned : 'home',
      roomCode: null,
      urlLocale: null,
      fromLegacyHash: true,
    };
  }

  // 2. Clean History API pathname (/learn, /arena, /profile, /play/:code, /es/...)
  const base = getBasePrefix();
  let pathname = window.location.pathname || '/';
  if (base && pathname.startsWith(base)) {
    pathname = pathname.slice(base.length) || '/';
  }
  const trimmed =
    pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

  let urlLocale: Locale | null = null;
  let subPath = trimmed;
  if (trimmed === '/es' || trimmed.startsWith('/es/')) {
    urlLocale = 'es';
    subPath = trimmed.slice(3) || '/';
  }

  const playMatch = /^\/play\/([A-Za-z0-9]{4,10})$/.exec(subPath);
  if (playMatch) {
    return {
      route: 'arena',
      roomCode: playMatch[1].toUpperCase(),
      urlLocale,
      fromLegacyHash: false,
    };
  }

  if (subPath === '/learn') {
    return { route: 'learn', roomCode: null, urlLocale, fromLegacyHash: false };
  }
  if (subPath === '/arena') {
    const roomParam = new URLSearchParams(window.location.search)
      .get('room')
      ?.trim()
      .toUpperCase();
    return {
      route: 'arena',
      roomCode: roomParam || null,
      urlLocale,
      fromLegacyHash: false,
    };
  }
  if (subPath === '/profile') {
    return { route: 'profile', roomCode: null, urlLocale, fromLegacyHash: false };
  }

  return { route: 'home', roomCode: null, urlLocale, fromLegacyHash: false };
}

function getInitialSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function scrollWindowToTop(): void {
  if (typeof window === 'undefined') return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialLoc = useMemo(() => parseBrowserLocation(), []);

  const [user, setUser] = useState<UserState>(() => {
    const loaded = loadUserState();
    let next = loaded;
    if (initialLoc.urlLocale && loaded.locale !== initialLoc.urlLocale) {
      next = { ...next, locale: initialLoc.urlLocale };
    }
    if (initialLoc.roomCode && !next.onboarded) {
      next = { ...next, onboarded: true };
    }
    return next;
  });
  const [route, setRoute] = useState<AppRoute>(() => initialLoc.route);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getInitialSystemDark(),
  );
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(() =>
    stockfishService.getStatus(),
  );
  const [pwa, setPwa] = useState<PwaState>(() => pwaManager.getState());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [arenaIntent, setArenaIntent] = useState<ArenaLaunchIntent | null>(() => {
    if (initialLoc.roomCode) {
      return { tab: 'online', roomCode: initialLoc.roomCode };
    }
    return null;
  });
  const [learnIntent, setLearnIntent] = useState<LearnLaunchIntent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  // Optional Cloud state (gracefully null when offline or running static-only)
  const [cloudConfig, setCloudConfig] = useState<CloudConfig | null>(null);
  const [cloudUser, setCloudUser] = useState<CloudPlayerProfile | null>(null);
  const [cloudLoading, setCloudLoading] = useState<boolean>(true);
  const [cloudSyncing, setCloudSyncing] = useState<boolean>(false);
  const [cloudSyncNote, setCloudSyncNote] = useState<string | null>(null);
  const [nameConflictSuggested, setNameConflictSuggested] = useState<boolean>(false);
  const [googleSignInModalOpen, setGoogleSignInModalOpen] = useState<boolean>(false);

  const userRef = useRef<UserState>(user);
  userRef.current = user;
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const cloudConfigRef = useRef<CloudConfig | null>(cloudConfig);
  cloudConfigRef.current = cloudConfig;

  const resolvedTheme: 'light' | 'dark' =
    user.appTheme === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : user.appTheme;

  // Listen for OS prefers-color-scheme changes for 3-way 'system' theme
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => setSystemPrefersDark(ev.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Apply resolved theme, dynamic theme-color meta, sound, voice engine, language, and persistence
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.lang = user.locale;
    soundEngine.setEnabled(user.soundEnabled);
    webSpeechEngine.setLocale(user.locale);
    webSpeechEngine.setRate(user.voiceRate ?? DEFAULT_VOICE_RATE);
    webSpeechEngine.setVerbosity(user.voiceVerbosity ?? 'off');
    saveUserState(user);

    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const targetColor = resolvedTheme === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
    if (themeMeta) {
      themeMeta.content = targetColor;
    } else {
      const created = document.createElement('meta');
      created.name = 'theme-color';
      created.content = targetColor;
      document.head.appendChild(created);
    }
  }, [user, resolvedTheme]);

  // Register opt-in Tier 2 WebGPU mini-LLM provider into CoachLlmService
  useEffect(() => {
    coachLlmService.registerProvider(webGpuLlmProvider);
    return () => {
      coachLlmService.unregisterProvider(webGpuLlmProvider.id);
    };
  }, []);

  // Sync opt-in Stage P3 neural pack & edge AI provider flags
  useEffect(() => {
    webGpuLlmProvider.setEnabled(Boolean(user.webGpuLlmEnabled));
  }, [user.webGpuLlmEnabled]);

  useEffect(() => {
    maiaPriorProvider.setEnabled(Boolean(user.maiaPriorEnabled));
  }, [user.maiaPriorEnabled]);

  useEffect(() => {
    const enabled = Boolean(user.kokoroTtsEnabled);
    kokoroTtsProvider.setEnabled(enabled);
    webSpeechEngine.registerExternalProvider(enabled ? kokoroTtsProvider : null);
    return () => {
      webSpeechEngine.registerExternalProvider(null);
    };
  }, [user.kokoroTtsEnabled]);

  useEffect(() => {
    workersAiCoachProvider.setEnabled(Boolean(user.workersAiSummaryEnabled));
    workersAiCoachProvider.setAuthenticated(Boolean(cloudUser));
  }, [user.workersAiSummaryEnabled, cloudUser]);

  // Sync document.title and meta[name="description"] per route and locale
  useEffect(() => {
    const loc = user.locale;
    let title: string;
    let description: string;

    if (route === 'arena' && arenaIntent?.roomCode) {
      title = tf(loc, 'seoPlayRoomTitle', { code: arenaIntent.roomCode });
      description = tf(loc, 'seoPlayRoomDesc', { code: arenaIntent.roomCode });
    } else if (route === 'learn') {
      title = t(loc, 'seoLearnTitle');
      description = t(loc, 'seoLearnDesc');
    } else if (route === 'arena') {
      title = t(loc, 'seoArenaTitle');
      description = t(loc, 'seoArenaDesc');
    } else if (route === 'profile') {
      title = t(loc, 'seoProfileTitle');
      description = t(loc, 'seoProfileDesc');
    } else {
      title = t(loc, 'seoHomeTitle');
      description = t(loc, 'seoHomeDesc');
    }

    document.title = title;
    const descMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (descMeta) {
      descMeta.content = description;
    }
  }, [route, user.locale, arenaIntent?.roomCode]);

  const ensureEngineReady = useCallback(async (): Promise<void> => {
    try {
      await stockfishService.init();
    } catch {
      // Status listener records error state gracefully for UI retry
    }
  }, []);

  // Defer Stockfish 19 WASM (~1.85 MB) boot until user is onboarded and enters Arena or Learn
  useEffect(() => {
    if (!user.onboarded) return;
    if (route === 'arena' || route === 'learn') {
      void ensureEngineReady();
    }
  }, [user.onboarded, route, ensureEngineReady]);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3400);
    },
    [],
  );

  const navigate = useCallback((next: AppRoute) => {
    soundEngine.play('click');
    setRoute(next);
    if (typeof window !== 'undefined') {
      const targetUrl = getRouteHref(next, userRef.current.locale);
      if (window.location.pathname !== targetUrl || window.location.hash || window.location.search) {
        window.history.pushState({ route: next }, '', targetUrl);
      }
    }
    scrollWindowToTop();
  }, []);

  const syncCloudCheckin = useCallback(
    async (silent = false): Promise<boolean> => {
      const snapshot = userRef.current;
      setCloudSyncing(true);
      try {
        const res = await cloudService.checkinProgress({
          trainingElo: snapshot.elo,
          trainingRd: snapshot.ratingDeviation,
          xp: snapshot.xp,
          gamesPlayed: snapshot.gamesPlayed,
          wins: snapshot.wins,
          draws: snapshot.draws,
          losses: snapshot.losses,
        });
        if (!res || !res.ok || !res.player) {
          if (!silent) {
            pushToast(
              snapshot.locale === 'es'
                ? 'Sincronización en la nube no disponible (modo local activo)'
                : 'Cloud check-in unavailable (local mode active)',
              'info',
            );
          }
          return false;
        }
        setCloudUser(res.player);
        setCloudSyncNote(res.note ?? null);
        if (!silent) {
          pushToast(
            res.throttled
              ? snapshot.locale === 'es'
                ? 'Perfil ya sincronizado hace unos segundos'
                : 'Already checked in a few seconds ago'
              : snapshot.locale === 'es'
                ? `Check-in validado · ${res.player.weeklyXp} XP esta semana`
                : `Check-in verified · ${res.player.weeklyXp} XP this week`,
            'xp',
          );
        }
        return true;
      } finally {
        setCloudSyncing(false);
      }
    },
    [pushToast],
  );

  const refreshCloudSession = useCallback(async (): Promise<CloudPlayerProfile | null> => {
    setCloudLoading(true);
    try {
      const [cfg, me] = await Promise.all([
        cloudService.getConfig(),
        cloudService.getMe(),
      ]);
      setCloudConfig(cfg);
      const profile = me?.authenticated ? me.player : null;
      setCloudUser(profile);
      if (profile) {
        setUser((prev) =>
          prev.name === 'Player' && profile.displayName !== 'Player'
            ? { ...prev, name: profile.displayName }
            : prev,
        );
      }
      return profile;
    } finally {
      setCloudLoading(false);
    }
  }, []);

  // Boot PWA listeners, Stockfish status subscription, clean History routing, and cloud discovery
  useEffect(() => {
    pwaManager.init();
    const unsubPwa = pwaManager.subscribe(setPwa);
    const unsubEngine = stockfishService.subscribeStatus(setEngineStatus);

    // Upgrade any initial legacy hash URL (#/arena?room=XXXXXX or #/learn) to clean History URL
    if (initialLoc.fromLegacyHash && typeof window !== 'undefined') {
      const cleanUrl = initialLoc.roomCode
        ? getPlayRoomHref(initialLoc.roomCode, userRef.current.locale)
        : getRouteHref(initialLoc.route, userRef.current.locale);
      window.history.replaceState({ route: initialLoc.route }, '', cleanUrl);
    }

    // Discover optional cloud configuration and active session
    void refreshCloudSession();

    const applyParsedLocation = (replaceLegacyHash: boolean) => {
      const parsed = parseBrowserLocation();
      setRoute(parsed.route);
      if (parsed.urlLocale && parsed.urlLocale !== userRef.current.locale) {
        setUser((prev) => ({ ...prev, locale: parsed.urlLocale! }));
      }
      if (parsed.roomCode) {
        setUser((prev) => (prev.onboarded ? prev : { ...prev, onboarded: true }));
        setArenaIntent({ tab: 'online', roomCode: parsed.roomCode });
      }
      if (replaceLegacyHash && parsed.fromLegacyHash) {
        const cleanUrl = parsed.roomCode
          ? getPlayRoomHref(parsed.roomCode, parsed.urlLocale ?? userRef.current.locale)
          : getRouteHref(parsed.route, parsed.urlLocale ?? userRef.current.locale);
        window.history.replaceState({ route: parsed.route }, '', cleanUrl);
      }
    };

    const onPopState = () => applyParsedLocation(false);
    const onHashChange = () => applyParsedLocation(true);
    const onOnline = () => {
      if (cloudConfigRef.current === null) {
        void refreshCloudSession();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('online', onOnline);

    return () => {
      unsubPwa();
      unsubEngine();
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('online', onOnline);
    };
  }, [initialLoc, refreshCloudSession]);

  // Complete Lichess OAuth2 PKCE callback (?code=...&state=...) once on mount
  const pkceHandledRef = useRef(false);
  useEffect(() => {
    if (pkceHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code')?.trim();
    const state = params.get('state')?.trim();
    if (!code || !state) return;

    let hasPending = false;
    try {
      hasPending = Boolean(window.sessionStorage.getItem(LICHESS_PKCE_PENDING_KEY));
    } catch {
      hasPending = false;
    }
    if (!hasPending) return;

    pkceHandledRef.current = true;
    const redirectUri = `${window.location.origin}${window.location.pathname}`;

    params.delete('code');
    params.delete('state');
    const remainingSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', cleanUrl);

    void completeLichessPkceCallback(code, state, redirectUri)
      .then(() => {
        window.dispatchEvent(new Event('eloquest-lichess-auth-changed'));
        pushToast(t(userRef.current.locale, 'explorerPkceConnectedToast'), 'xp');
      })
      .catch(() => {
        pushToast(t(userRef.current.locale, 'explorerPkceErrorToast'), 'error');
      });
  }, [pushToast]);

  const openArenaWithIntent = useCallback((intent: ArenaLaunchIntent) => {
    soundEngine.play('click');
    setArenaIntent(intent);
    setRoute('arena');
    if (typeof window !== 'undefined') {
      const targetUrl = intent.roomCode
        ? getPlayRoomHref(intent.roomCode, userRef.current.locale)
        : getRouteHref('arena', userRef.current.locale);
      if (window.location.pathname !== targetUrl || window.location.hash || window.location.search) {
        window.history.pushState({ route: 'arena' }, '', targetUrl);
      }
    }
    scrollWindowToTop();
  }, []);

  const openLearnWithIntent = useCallback(
    (intent: LearnLaunchIntent) => {
      setLearnIntent(intent);
      navigate('learn');
    },
    [navigate],
  );

  const updateUser = useCallback((updater: (prev: UserState) => UserState) => {
    setUser((prev) => updater(prev));
  }, []);

  const addXp = useCallback(
    (amount: number, reason?: string) => {
      if (amount <= 0) return;
      setUser((prev) => {
        const nextXp = prev.xp + amount;
        const nextLevel = getLevelFromXp(nextXp);
        if (nextLevel > prev.level) {
          soundEngine.play('victory');
          setTimeout(() => {
            pushToast(
              prev.locale === 'es'
                ? `Nivel ${nextLevel} desbloqueado`
                : `Level ${nextLevel} unlocked!`,
              'level',
            );
          }, 150);
        }
        return { ...prev, xp: nextXp, level: nextLevel };
      });
      pushToast(`+${amount} XP${reason ? ` · ${reason}` : ''}`, 'xp');
    },
    [pushToast],
  );

  const adjustElo = useCallback((delta: number) => {
    if (delta === 0) return;
    setUser((prev) => {
      const nextElo = Math.max(400, Math.min(2600, prev.elo + delta));
      const history = [...prev.eloHistory, nextElo].slice(-20);
      return { ...prev, elo: nextElo, eloHistory: history };
    });
  }, []);

  const updatePuzzleRating = useCallback(
    (
      puzzleRating: number,
      puzzleRd: number,
      solved: boolean,
    ): { rating: number; delta: number } => {
      const bounds = {
        minRating: 400,
        maxRating: 2800,
        minRd: 45,
        maxRd: 350,
      };
      const snapshot = userRef.current;
      const baseRating = snapshot.puzzleRating ?? snapshot.elo;
      const baseRd = snapshot.puzzleRd ?? 150;
      const baseVolatility = snapshot.puzzleVolatility ?? DEFAULT_GLICKO2_VOLATILITY;
      const preview = updateSingleMatchGlicko2(
        { rating: baseRating, rd: baseRd, volatility: baseVolatility },
        { rating: puzzleRating, rd: puzzleRd },
        solved ? 1 : 0,
        bounds,
      );
      const previewRating = Math.round(preview.rating);
      const previewDelta = previewRating - Math.round(baseRating);

      setUser((prev) => {
        const currentRating = prev.puzzleRating ?? prev.elo;
        const currentRd = prev.puzzleRd ?? 150;
        const currentVol = prev.puzzleVolatility ?? DEFAULT_GLICKO2_VOLATILITY;
        const updated = updateSingleMatchGlicko2(
          { rating: currentRating, rd: currentRd, volatility: currentVol },
          { rating: puzzleRating, rd: puzzleRd },
          solved ? 1 : 0,
          bounds,
        );
        return {
          ...prev,
          puzzleRating: Math.round(updated.rating),
          puzzleRd: Math.round(updated.rd),
          puzzleVolatility: Math.round(updated.volatility * 10000) / 10000,
        };
      });

      return { rating: previewRating, delta: previewDelta };
    },
    [],
  );

  const setPremoveEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, premoveEnabled: enabled }));
  }, []);

  const setVoiceVerbosity = useCallback((verbosity: VoiceVerbosity) => {
    soundEngine.play('click');
    if (verbosity === 'off') {
      webSpeechEngine.stop();
    } else {
      webSpeechEngine.unlock();
    }
    webSpeechEngine.setVerbosity(verbosity);
    setUser((prev) => ({ ...prev, voiceVerbosity: verbosity }));
  }, []);

  const setVoiceRate = useCallback((rate: number) => {
    const clamped = Math.max(
      VOICE_RATE_MIN,
      Math.min(VOICE_RATE_MAX, Math.round(rate * 100) / 100),
    );
    webSpeechEngine.setRate(clamped);
    setUser((prev) => ({ ...prev, voiceRate: clamped }));
  }, []);

  const setBlindfoldMode = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    if (enabled) {
      webSpeechEngine.unlock();
    }
    setUser((prev) => ({ ...prev, blindfoldMode: enabled }));
  }, []);

  const setSelectedBotId = useCallback((botId: string) => {
    const cleaned = botId.trim().toLowerCase();
    if (!cleaned) return;
    setUser((prev) => ({ ...prev, selectedBotId: cleaned }));
  }, []);

  const setCoachLlmEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, coachLlmEnabled: enabled }));
  }, []);

  const setMaiaPriorEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, maiaPriorEnabled: enabled }));
  }, []);

  const setWebGpuLlmEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, webGpuLlmEnabled: enabled }));
  }, []);

  const setKokoroTtsEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, kokoroTtsEnabled: enabled }));
  }, []);

  const setWorkersAiSummaryEnabled = useCallback((enabled: boolean) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, workersAiSummaryEnabled: enabled }));
  }, []);

  const markLessonCompleted = useCallback(
    (lessonId: string, xpBonus = 0) => {
      const cleaned = lessonId.trim();
      if (!cleaned) return;
      const alreadyDone = (userRef.current.completedLessonIds ?? []).includes(cleaned);
      setUser((prev) => {
        const existing = prev.completedLessonIds ?? [];
        const nextIds = existing.includes(cleaned)
          ? existing
          : [...existing, cleaned].slice(-100);
        return {
          ...prev,
          completedLessonIds: nextIds,
          dailyMissions: {
            ...prev.dailyMissions,
            lessonDone: true,
          },
        };
      });
      if (!alreadyDone && xpBonus > 0) {
        addXp(xpBonus, t(userRef.current.locale, 'lessonsCompleteTitle'));
      }
    },
    [addXp],
  );

  const recordPuzzleResult = useCallback((puzzleId: string, mistakes: number) => {
    const quality = mistakes === 0 ? 5 : mistakes === 1 ? 4 : 2;
    setUser((prev) => {
      const completed = prev.completedPuzzles.includes(puzzleId)
        ? prev.completedPuzzles
        : [...prev.completedPuzzles, puzzleId];
      const nextCard = reviewSrsCard(prev.srsCards[puzzleId], puzzleId, quality);
      return {
        ...prev,
        completedPuzzles: completed,
        srsCards: { ...prev.srsCards, [puzzleId]: nextCard },
        dailyMissions: {
          ...prev.dailyMissions,
          puzzlesSolved: prev.dailyMissions.puzzlesSolved + 1,
        },
        skills: {
          ...prev.skills,
          tactics: Math.min(99, prev.skills.tactics + (mistakes === 0 ? 2 : 1)),
          vision: Math.min(99, prev.skills.vision + (mistakes === 0 ? 1 : 0)),
        },
      };
    });
  }, []);

  const recordGameResult = useCallback((record: GameRecord) => {
    setUser((prev) => {
      const nextElo = Math.max(400, Math.min(2600, prev.elo + record.eloDelta));
      const nextRd =
        record.mode === 'stockfish'
          ? updateRatingDeviationAfterGame(prev.ratingDeviation)
          : prev.ratingDeviation;
      const eloHistory = [...prev.eloHistory, nextElo].slice(-20);
      const accuracyHistory =
        record.accuracy > 0
          ? [...prev.accuracyHistory, record.accuracy].slice(-20)
          : prev.accuracyHistory;
      return {
        ...prev,
        elo: nextElo,
        ratingDeviation: nextRd,
        eloHistory,
        accuracyHistory,
        gamesPlayed: prev.gamesPlayed + 1,
        wins: prev.wins + (record.result === 'win' ? 1 : 0),
        draws: prev.draws + (record.result === 'draw' ? 1 : 0),
        losses: prev.losses + (record.result === 'loss' ? 1 : 0),
        dailyMissions: {
          ...prev.dailyMissions,
          aiGamePlayed:
            prev.dailyMissions.aiGamePlayed || record.mode === 'stockfish',
        },
        skills: {
          ...prev.skills,
          precision:
            record.accuracy > 0
              ? Math.round((prev.skills.precision * 2 + record.accuracy) / 3)
              : prev.skills.precision,
        },
        gameArchive: [record, ...prev.gameArchive].slice(0, 50),
      };
    });
  }, []);

  const setLocale = useCallback((locale: Locale) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, locale }));
    if (typeof window !== 'undefined') {
      const parsed = parseBrowserLocation();
      const targetUrl = parsed.roomCode
        ? getPlayRoomHref(parsed.roomCode, locale)
        : getRouteHref(routeRef.current, locale);
      if (window.location.pathname !== targetUrl) {
        window.history.replaceState({ route: routeRef.current }, '', targetUrl);
      }
    }
  }, []);

  const setAppTheme = useCallback((appTheme: AppTheme) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, appTheme }));
  }, []);

  const toggleAppTheme = useCallback(() => {
    soundEngine.play('click');
    setUser((prev) => {
      const effectiveDark =
        prev.appTheme === 'system' ? systemPrefersDark : prev.appTheme === 'dark';
      return {
        ...prev,
        appTheme: effectiveDark ? 'light' : 'dark',
      };
    });
  }, [systemPrefersDark]);

  const setBoardTheme = useCallback((boardTheme: BoardThemeId) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, boardTheme }));
  }, []);

  const cycleBoardTheme = useCallback(() => {
    const order: BoardThemeId[] = ['forest', 'walnut', 'slate', 'obsidian'];
    const labels: Record<BoardThemeId, 'boardThemeForest' | 'boardThemeWalnut' | 'boardThemeSlate' | 'boardThemeObsidian'> = {
      forest: 'boardThemeForest',
      walnut: 'boardThemeWalnut',
      slate: 'boardThemeSlate',
      obsidian: 'boardThemeObsidian',
    };
    soundEngine.play('click');
    setUser((prev) => {
      const next = order[(order.indexOf(prev.boardTheme) + 1) % order.length];
      pushToast(`${t(prev.locale, 'boardThemeLabel')}: ${t(prev.locale, labels[next])}`);
      return { ...prev, boardTheme: next };
    });
  }, [pushToast]);

  const toggleSound = useCallback(() => {
    setUser((prev) => {
      const next = !prev.soundEnabled;
      soundEngine.setEnabled(next);
      if (next) soundEngine.play('move');
      return { ...prev, soundEnabled: next };
    });
  }, []);

  const setMethodology = useCallback(
    (id: MethodologyId) => {
      soundEngine.play('success');
      setUser((prev) => ({ ...prev, preferredMethodology: id }));
      pushToast(
        user.locale === 'es'
          ? 'Metodología principal actualizada'
          : 'Primary methodology updated',
        'xp',
      );
    },
    [pushToast, user.locale],
  );

  const resetOnboarding = useCallback(() => {
    setUser((prev) => ({ ...prev, onboarded: false }));
  }, []);

  const resetAllData = useCallback(() => {
    const fresh = createDefaultState();
    setUser(fresh);
    saveUserState(fresh);
    pushToast(
      user.locale === 'es' ? 'Datos reiniciados' : 'All progress reset',
      'info',
    );
  }, [pushToast, user.locale]);

  const exportBackup = useCallback(() => exportUserStateJson(user), [user]);

  const importBackup = useCallback(
    (raw: string) => {
      const parsed = parseImportedStateJson(raw);
      if (!parsed) return false;
      setUser(parsed);
      saveUserState(parsed);
      pushToast(
        parsed.locale === 'es'
          ? 'Respaldo restaurado correctamente'
          : 'Backup restored successfully',
        'xp',
      );
      return true;
    },
    [pushToast],
  );

  const triggerPwaInstall = useCallback(async () => {
    if (pwa.canInstallNative) {
      const outcome = await pwaManager.promptInstall();
      if (outcome === 'accepted') {
        pushToast(
          user.locale === 'es'
            ? 'ELOQUEST instalada como app'
            : 'ELOQUEST installed as app!',
          'xp',
        );
      }
      return;
    }
    setInstallGuideOpen(true);
  }, [pwa.canInstallNative, pushToast, user.locale]);

  const startGoogleSignIn = useCallback(() => {
    setGoogleSignInModalOpen(true);
  }, []);

  const closeGoogleSignIn = useCallback(() => {
    setGoogleSignInModalOpen(false);
  }, []);

  const completeGoogleSignIn = useCallback(
    async (credential: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await cloudService.verifyGoogleCredential(
        credential,
        userRef.current.name,
      );
      if (!res.ok || !res.player) {
        return {
          ok: false,
          error:
            res.error ??
            (userRef.current.locale === 'es'
              ? 'No se pudo verificar el inicio de sesión con Google.'
              : 'Could not verify Google Sign-In.'),
        };
      }

      const profile = res.player;
      const es = userRef.current.locale === 'es';
      setCloudUser(profile);
      setUser((prev) => ({
        ...prev,
        onboarded: true,
        name: profile.displayName,
      }));

      if (res.status === 'name-taken' || profile.duplicateNameCount > 1) {
        setNameConflictSuggested(true);
        pushToast(
          es
            ? `Cuenta creada (${profile.displayName}#${profile.tag}) · Hay otro jugador con ese apodo`
            : `Registered as ${profile.displayName}#${profile.tag} · Another player shares this name`,
          'info',
        );
      } else if (res.status === 'registered') {
        pushToast(
          es
            ? `Identidad en la nube creada: ${profile.displayName}#${profile.tag}`
            : `Cloud identity reserved: ${profile.displayName}#${profile.tag}`,
          'level',
        );
      } else {
        pushToast(
          es
            ? `Bienvenido de nuevo, ${profile.displayName}#${profile.tag}`
            : `Welcome back, ${profile.displayName}#${profile.tag}`,
          'xp',
        );
      }

      void syncCloudCheckin(true);
      return { ok: true };
    },
    [pushToast, syncCloudCheckin],
  );

  const updateCloudDisplayName = useCallback(
    async (displayName: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = displayName.trim();
      if (trimmed.length < 2 || trimmed.length > 24) {
        return {
          ok: false,
          error:
            userRef.current.locale === 'es'
              ? 'El apodo debe tener entre 2 y 24 caracteres.'
              : 'Display name must be between 2 and 24 characters.',
        };
      }
      // Always update local name immediately
      setUser((prev) => ({ ...prev, name: trimmed }));

      if (!cloudUser) {
        pushToast(
          userRef.current.locale === 'es'
            ? 'Nombre local actualizado'
            : 'Local display name updated',
          'xp',
        );
        return { ok: true };
      }

      const res = await cloudService.updateDisplayName(trimmed);
      if (!res.ok || !res.player) {
        return { ok: false, error: res.error ?? 'Could not update cloud display name.' };
      }
      setCloudUser(res.player);
      setNameConflictSuggested(res.player.duplicateNameCount > 1);
      pushToast(
        userRef.current.locale === 'es'
          ? `Apodo actualizado: ${res.player.displayName}#${res.player.tag}`
          : `Display name updated: ${res.player.displayName}#${res.player.tag}`,
        'xp',
      );
      return { ok: true };
    },
    [cloudUser, pushToast],
  );

  const logoutCloud = useCallback(async () => {
    await cloudService.logout();
    setCloudUser(null);
    setCloudSyncNote(null);
    setNameConflictSuggested(false);
    pushToast(
      userRef.current.locale === 'es'
        ? 'Sesión en la nube cerrada · Tu progreso local sigue intacto'
        : 'Signed out of cloud · Your local progress stays intact',
      'info',
    );
  }, [pushToast]);

  const deleteCloudAccount = useCallback(async (): Promise<boolean> => {
    const ok = await cloudService.deleteAccount();
    if (!ok) {
      pushToast(
        userRef.current.locale === 'es'
          ? 'No se pudo eliminar la cuenta en la nube'
          : 'Could not delete cloud account',
        'error',
      );
      return false;
    }
    setCloudUser(null);
    setCloudSyncNote(null);
    setNameConflictSuggested(false);
    pushToast(
      userRef.current.locale === 'es'
        ? 'Cuenta en la nube eliminada permanentemente · Datos locales conservados'
        : 'Cloud account permanently deleted · Local device data preserved',
      'info',
    );
    return true;
  }, [pushToast]);

  const dismissNameConflict = useCallback(() => {
    setNameConflictSuggested(false);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      route,
      resolvedTheme,
      engineStatus,
      pwa,
      toasts,
      arenaIntent,
      learnIntent,
      installGuideOpen,
      cloudConfig,
      cloudUser,
      cloudLoading,
      cloudSyncing,
      cloudSyncNote,
      nameConflictSuggested,
      googleSignInModalOpen,
      dismissNameConflict,
      setInstallGuideOpen,
      clearArenaIntent: () => setArenaIntent(null),
      clearLearnIntent: () => setLearnIntent(null),
      navigate,
      openArenaWithIntent,
      openLearnWithIntent,
      ensureEngineReady,
      pushToast,
      updateUser,
      addXp,
      adjustElo,
      updatePuzzleRating,
      setPremoveEnabled,
      setVoiceVerbosity,
      setVoiceRate,
      setBlindfoldMode,
      setSelectedBotId,
      setCoachLlmEnabled,
      setMaiaPriorEnabled,
      setWebGpuLlmEnabled,
      setKokoroTtsEnabled,
      setWorkersAiSummaryEnabled,
      markLessonCompleted,
      recordPuzzleResult,
      recordGameResult,
      setLocale,
      toggleAppTheme,
      setAppTheme,
      setBoardTheme,
      cycleBoardTheme,
      toggleSound,
      setMethodology,
      resetOnboarding,
      resetAllData,
      exportBackup,
      importBackup,
      triggerPwaInstall,
      startGoogleSignIn,
      closeGoogleSignIn,
      completeGoogleSignIn,
      refreshCloudSession,
      updateCloudDisplayName,
      syncCloudCheckin,
      logoutCloud,
      deleteCloudAccount,
    }),
    [
      user,
      route,
      resolvedTheme,
      engineStatus,
      pwa,
      toasts,
      arenaIntent,
      learnIntent,
      installGuideOpen,
      cloudConfig,
      cloudUser,
      cloudLoading,
      cloudSyncing,
      cloudSyncNote,
      nameConflictSuggested,
      googleSignInModalOpen,
      dismissNameConflict,
      navigate,
      openArenaWithIntent,
      openLearnWithIntent,
      ensureEngineReady,
      pushToast,
      updateUser,
      addXp,
      adjustElo,
      updatePuzzleRating,
      setPremoveEnabled,
      setVoiceVerbosity,
      setVoiceRate,
      setBlindfoldMode,
      setSelectedBotId,
      setCoachLlmEnabled,
      setMaiaPriorEnabled,
      setWebGpuLlmEnabled,
      setKokoroTtsEnabled,
      setWorkersAiSummaryEnabled,
      markLessonCompleted,
      recordPuzzleResult,
      recordGameResult,
      setLocale,
      toggleAppTheme,
      setAppTheme,
      setBoardTheme,
      cycleBoardTheme,
      toggleSound,
      setMethodology,
      resetOnboarding,
      resetAllData,
      exportBackup,
      importBackup,
      triggerPwaInstall,
      startGoogleSignIn,
      closeGoogleSignIn,
      completeGoogleSignIn,
      refreshCloudSession,
      updateCloudDisplayName,
      syncCloudCheckin,
      logoutCloud,
      deleteCloudAccount,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
