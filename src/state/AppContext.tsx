import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { soundEngine } from '../core/audio/SoundEngine';
import {
  cloudService,
  type CloudConfig,
  type CloudPlayerProfile,
} from '../core/cloud/CloudService';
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
  tab?: 'setup' | 'ai' | 'friend' | 'online' | 'rush' | 'analysis';
  pgn?: string;
  fen?: string;
  reviewGameId?: string;
  roomCode?: string;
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
  startGoogleSignIn: (returnTo?: 'profile' | 'arena') => void;
  closeGoogleSignIn: () => void;
  completeGoogleSignIn: (credential: string) => Promise<{ ok: boolean; error?: string }>;
  refreshCloudSession: () => Promise<CloudPlayerProfile | null>;
  updateCloudDisplayName: (displayName: string) => Promise<{ ok: boolean; error?: string }>;
  syncCloudCheckin: (silent?: boolean) => Promise<boolean>;
  logoutCloud: () => Promise<void>;
  deleteCloudAccount: () => Promise<boolean>;
}

const VALID_ROUTES: AppRoute[] = ['home', 'learn', 'arena', 'profile'];

function parseHashLocation(): { route: AppRoute; params: URLSearchParams } {
  if (typeof window === 'undefined') {
    return { route: 'home', params: new URLSearchParams() };
  }
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const cleaned = pathPart as AppRoute;
  return {
    route: VALID_ROUTES.includes(cleaned) ? cleaned : 'home',
    params: new URLSearchParams(queryPart ?? ''),
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<UserState>(() => loadUserState());
  const [route, setRoute] = useState<AppRoute>(() => parseHashLocation().route);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(() =>
    stockfishService.getStatus(),
  );
  const [pwa, setPwa] = useState<PwaState>(() => pwaManager.getState());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [arenaIntent, setArenaIntent] = useState<ArenaLaunchIntent | null>(() => {
    const { route: initialRoute, params } = parseHashLocation();
    const room = params.get('room');
    if (initialRoute === 'arena' && room) {
      return { tab: 'online', roomCode: room.trim().toUpperCase() };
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

  // Apply theme, sound, and language attributes to document
  useEffect(() => {
    document.documentElement.dataset.theme = user.appTheme;
    document.documentElement.lang = user.locale;
    soundEngine.setEnabled(user.soundEnabled);
    saveUserState(user);
  }, [user]);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3400);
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

  // Boot Stockfish 19 WASM, PWA listeners, hash deep-links, and optional cloud discovery
  useEffect(() => {
    pwaManager.init();
    const unsubPwa = pwaManager.subscribe(setPwa);
    const unsubEngine = stockfishService.subscribeStatus(setEngineStatus);
    void stockfishService.init().catch(() => {
      // Status listener records error state gracefully
    });

    // If a visitor lands directly on a multiplayer invite link, let them jump right into the room
    const initial = parseHashLocation();
    const initialRoom = initial.params.get('room');
    if (initial.route === 'arena' && initialRoom) {
      setUser((prev) => (prev.onboarded ? prev : { ...prev, onboarded: true }));
    }

    // Check optional cloud status & handle Google OAuth redirect feedback
    const cloudFlag = initial.params.get('cloud');
    const cloudError = initial.params.get('cloudError');

    void refreshCloudSession().then((profile) => {
      const es = userRef.current.locale === 'es';
      if (cloudError) {
        pushToast(
          cloudError === 'cancelled'
            ? es
              ? 'Inicio de sesión con Google cancelado — sigues en modo local'
              : 'Google sign-in cancelled — continuing locally'
            : es
              ? 'No se pudo completar el inicio de sesión con Google'
              : 'Could not complete Google sign-in',
          'error',
        );
        window.history.replaceState(null, '', `#/${initial.route}`);
        return;
      }

      if (profile && cloudFlag) {
        setUser((prev) => ({
          ...prev,
          onboarded: true,
          name: profile.displayName,
        }));
        if (cloudFlag === 'name-taken' || profile.duplicateNameCount > 1) {
          setNameConflictSuggested(true);
          pushToast(
            es
              ? `Cuenta creada (${profile.displayName}#${profile.tag}) · Hay otro jugador con ese apodo`
              : `Registered as ${profile.displayName}#${profile.tag} · Another player shares this name`,
            'info',
          );
        } else if (cloudFlag === 'registered') {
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
        // Automatically perform an initial validated check-in of local training stats
        void syncCloudCheckin(true);
        window.history.replaceState(null, '', `#/${initial.route}`);
      }
    });

    const onHashChange = () => {
      const parsed = parseHashLocation();
      setRoute(parsed.route);
      const room = parsed.params.get('room');
      if (parsed.route === 'arena' && room) {
        setUser((prev) => (prev.onboarded ? prev : { ...prev, onboarded: true }));
        setArenaIntent({ tab: 'online', roomCode: room.trim().toUpperCase() });
      }
    };
    window.addEventListener('hashchange', onHashChange);

    return () => {
      unsubPwa();
      unsubEngine();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [pushToast, refreshCloudSession, syncCloudCheckin]);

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

  const startGoogleSignIn = useCallback(
    (_returnTo: 'profile' | 'arena' = 'profile') => {
      setGoogleSignInModalOpen(true);
    },
    [],
  );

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
