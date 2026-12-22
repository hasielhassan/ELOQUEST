import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { soundEngine } from '../core/audio/SoundEngine';
import {
  stockfishService,
  type EngineStatus,
} from '../core/engine/StockfishService';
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
} from '../core/storage/types';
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
  tab?: 'setup' | 'ai' | 'friend' | 'rush' | 'analysis';
  pgn?: string;
  fen?: string;
  reviewGameId?: string;
}

export interface LearnLaunchIntent {
  nodeId?: string;
  puzzleId?: string;
  srsOnly?: boolean;
}

interface AppContextValue {
  user: UserState;
  route: AppRoute;
  engineStatus: EngineStatus;
  pwa: PwaState;
  toasts: ToastMessage[];
  arenaIntent: ArenaLaunchIntent | null;
  learnIntent: LearnLaunchIntent | null;
  installGuideOpen: boolean;
  setInstallGuideOpen: (open: boolean) => void;
  clearArenaIntent: () => void;
  clearLearnIntent: () => void;
  navigate: (route: AppRoute) => void;
  openArenaWithIntent: (intent: ArenaLaunchIntent) => void;
  openLearnWithIntent: (intent: LearnLaunchIntent) => void;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  updateUser: (updater: (prev: UserState) => UserState) => void;
  addXp: (amount: number, reason?: string) => void;
  adjustElo: (delta: number) => void;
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
}

const VALID_ROUTES: AppRoute[] = ['home', 'learn', 'arena', 'profile'];

function readRouteFromHash(): AppRoute {
  if (typeof window === 'undefined') return 'home';
  const cleaned = window.location.hash.replace(/^#\/?/, '').split('?')[0] as AppRoute;
  return VALID_ROUTES.includes(cleaned) ? cleaned : 'home';
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<UserState>(() => loadUserState());
  const [route, setRoute] = useState<AppRoute>(() => readRouteFromHash());
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(() =>
    stockfishService.getStatus(),
  );
  const [pwa, setPwa] = useState<PwaState>(() => pwaManager.getState());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [arenaIntent, setArenaIntent] = useState<ArenaLaunchIntent | null>(null);
  const [learnIntent, setLearnIntent] = useState<LearnLaunchIntent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  // Apply theme, sound, and language attributes to document
  useEffect(() => {
    document.documentElement.dataset.theme = user.appTheme;
    document.documentElement.lang = user.locale;
    soundEngine.setEnabled(user.soundEnabled);
    saveUserState(user);
  }, [user]);

  // Boot Stockfish 19 WASM in background & initialize PWA listeners
  useEffect(() => {
    pwaManager.init();
    const unsubPwa = pwaManager.subscribe(setPwa);
    const unsubEngine = stockfishService.subscribeStatus(setEngineStatus);
    // Warm up Stockfish silently so first move is instant
    void stockfishService.init().catch(() => {
      // Status listener records error state gracefully
    });

    const onHashChange = () => {
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);

    return () => {
      unsubPwa();
      unsubEngine();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3000);
    },
    [],
  );

  const navigate = useCallback((next: AppRoute) => {
    soundEngine.play('click');
    setRoute(next);
    if (window.location.hash !== `#/${next}`) {
      window.location.hash = `#/${next}`;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openArenaWithIntent = useCallback(
    (intent: ArenaLaunchIntent) => {
      setArenaIntent(intent);
      navigate('arena');
    },
    [navigate],
  );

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
  }, []);

  const setAppTheme = useCallback((appTheme: AppTheme) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, appTheme }));
  }, []);

  const toggleAppTheme = useCallback(() => {
    soundEngine.play('click');
    setUser((prev) => ({
      ...prev,
      appTheme: prev.appTheme === 'light' ? 'dark' : 'light',
    }));
  }, []);

  const setBoardTheme = useCallback((boardTheme: BoardThemeId) => {
    soundEngine.play('click');
    setUser((prev) => ({ ...prev, boardTheme }));
  }, []);

  const cycleBoardTheme = useCallback(() => {
    const order: BoardThemeId[] = ['forest', 'walnut', 'slate', 'obsidian'];
    soundEngine.play('click');
    setUser((prev) => {
      const next = order[(order.indexOf(prev.boardTheme) + 1) % order.length];
      pushToast(
        prev.locale === 'es'
          ? `Tablero: ${next.toUpperCase()}`
          : `Board theme: ${next.toUpperCase()}`,
      );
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

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      route,
      engineStatus,
      pwa,
      toasts,
      arenaIntent,
      learnIntent,
      installGuideOpen,
      setInstallGuideOpen,
      clearArenaIntent: () => setArenaIntent(null),
      clearLearnIntent: () => setLearnIntent(null),
      navigate,
      openArenaWithIntent,
      openLearnWithIntent,
      pushToast,
      updateUser,
      addXp,
      adjustElo,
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
    }),
    [
      user,
      route,
      engineStatus,
      pwa,
      toasts,
      arenaIntent,
      learnIntent,
      installGuideOpen,
      navigate,
      openArenaWithIntent,
      openLearnWithIntent,
      pushToast,
      updateUser,
      addXp,
      adjustElo,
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
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
