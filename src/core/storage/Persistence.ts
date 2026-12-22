import { computeNextStreak, getTodayDateKey } from '../training/RatingEngine';
import type { UserState } from './types';

export const STORAGE_KEY = 'eloquest_pro_state_v2';
const CURRENT_VERSION = 2;

export function createDefaultState(): UserState {
  const today = getTodayDateKey();
  return {
    version: CURRENT_VERSION,
    onboarded: false,
    name: 'Player',
    locale: 'en',
    appTheme: 'light',
    boardTheme: 'forest',
    soundEnabled: true,
    showCoordinates: true,
    elo: 800,
    ratingDeviation: 240,
    xp: 50,
    level: 1,
    streak: 1,
    lastActiveDate: today,
    preferredMethodology: 'tactical',
    methodologyScores: {
      tactical: 94,
      traps: 84,
      woodpecker: 80,
      positional: 74,
    },
    completedNodes: [],
    completedPuzzles: [],
    srsCards: {},
    puzzleRushBest: 0,
    gamesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    skills: {
      tactics: 40,
      openings: 38,
      endgames: 36,
      vision: 40,
      precision: 42,
    },
    dailyMissions: {
      dateKey: today,
      puzzlesSolved: 0,
      lessonDone: false,
      aiGamePlayed: false,
    },
    eloHistory: [800],
    accuracyHistory: [74, 79],
    gameArchive: [],
  };
}

export function loadUserState(): UserState {
  const defaults = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserState>;
    const today = getTodayDateKey();

    const streakState = computeNextStreak(
      parsed.streak ?? defaults.streak,
      parsed.lastActiveDate ?? '',
      today,
    );

    const dailyMissions =
      parsed.dailyMissions && parsed.dailyMissions.dateKey === today
        ? parsed.dailyMissions
        : {
            dateKey: today,
            puzzlesSolved: 0,
            lessonDone: false,
            aiGamePlayed: false,
          };

    const inferredRd =
      typeof parsed.ratingDeviation === 'number' && Number.isFinite(parsed.ratingDeviation)
        ? parsed.ratingDeviation
        : (parsed.gamesPlayed ?? 0) >= 5
          ? 85
          : 180;

    return {
      ...defaults,
      ...parsed,
      version: CURRENT_VERSION,
      ratingDeviation: inferredRd,
      streak: streakState.streak,
      lastActiveDate: streakState.lastActiveDate,
      dailyMissions,
      skills: { ...defaults.skills, ...(parsed.skills ?? {}) },
      methodologyScores: {
        ...defaults.methodologyScores,
        ...(parsed.methodologyScores ?? {}),
      },
      srsCards: parsed.srsCards ?? {},
      gameArchive: Array.isArray(parsed.gameArchive) ? parsed.gameArchive : [],
      eloHistory:
        Array.isArray(parsed.eloHistory) && parsed.eloHistory.length >= 1
          ? parsed.eloHistory
          : [parsed.elo ?? defaults.elo],
      accuracyHistory: Array.isArray(parsed.accuracyHistory)
        ? parsed.accuracyHistory
        : defaults.accuracyHistory,
    };
  } catch {
    return defaults;
  }
}

export function saveUserState(state: UserState): void {
  try {
    // Keep archive bounded to prevent localStorage quota exhaustion (last 50 games)
    const bounded: UserState = {
      ...state,
      gameArchive: state.gameArchive.slice(0, 50),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Graceful no-op in restricted/private storage mode
  }
}

export function exportUserStateJson(state: UserState): string {
  return JSON.stringify(
    {
      app: 'ELOQUEST',
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2,
  );
}

export function parseImportedStateJson(raw: string): UserState | null {
  try {
    const parsed = JSON.parse(raw) as { state?: Partial<UserState> } | Partial<UserState>;
    const candidate =
      'state' in parsed && parsed.state ? parsed.state : (parsed as Partial<UserState>);
    if (typeof candidate.elo !== 'number' || typeof candidate.xp !== 'number') {
      return null;
    }
    const defaults = createDefaultState();
    return {
      ...defaults,
      ...candidate,
      version: CURRENT_VERSION,
      skills: { ...defaults.skills, ...(candidate.skills ?? {}) },
      methodologyScores: {
        ...defaults.methodologyScores,
        ...(candidate.methodologyScores ?? {}),
      },
      srsCards: candidate.srsCards ?? {},
      gameArchive: Array.isArray(candidate.gameArchive) ? candidate.gameArchive : [],
    };
  } catch {
    return null;
  }
}
