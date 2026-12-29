import { computeNextStreak, getLevelFromXp, getTodayDateKey } from '../training/RatingEngine';
import type {
  AnalyzedMoveRecord,
  AppTheme,
  BoardThemeId,
  GameRecord,
  Locale,
  MethodologyId,
  MoveClassification,
  MoveQuality,
  PieceColor,
  SrsCard,
  UserState,
  VoiceVerbosity,
} from './types';

export const STORAGE_KEY = 'eloquest_pro_state_v2';
export const MAX_BACKUP_BYTES = 1024 * 1024; // 1 MB
const CURRENT_VERSION = 2;
const DEFAULT_BOT_ID = 'marie-antoinette';
const BOT_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_LOCALES: readonly Locale[] = ['en', 'es'];
const ALLOWED_APP_THEMES: readonly AppTheme[] = ['light', 'dark', 'system'];
const ALLOWED_BOARD_THEMES: readonly BoardThemeId[] = ['forest', 'walnut', 'slate', 'obsidian'];
const ALLOWED_VOICE_VERBOSITIES: readonly VoiceVerbosity[] = ['off', 'moves', 'coach', 'blindfold'];
const ALLOWED_METHODOLOGIES: readonly MethodologyId[] = [
  'tactical',
  'traps',
  'positional',
  'woodpecker',
];
const ALLOWED_GAME_MODES = ['stockfish', 'friend', 'online'] as const;
const ALLOWED_COLORS: readonly PieceColor[] = ['w', 'b'];
const ALLOWED_RESULTS = ['win', 'loss', 'draw'] as const;
const ALLOWED_MOVE_QUALITIES: readonly MoveQuality[] = [
  'book',
  'brilliant',
  'great',
  'best',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeString(val: unknown, maxLen: number, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  // Strip ASCII control characters and trim whitespace
  const cleaned = val.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeDateKey(val: unknown, fallback: string): string {
  if (typeof val === 'string' && DATE_KEY_RE.test(val)) return val;
  return fallback;
}

function sanitizeEnum<T extends string>(
  val: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

function sanitizeStringArray(
  val: unknown,
  maxItems: number,
  maxItemLen: number,
): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (out.length >= maxItems) break;
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxItemLen);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

function sanitizeNumberArray(
  val: unknown,
  maxItems: number,
  min: number,
  max: number,
  fallback: number[],
): number[] {
  if (!Array.isArray(val)) return [...fallback];
  const out: number[] = [];
  for (const item of val) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      out.push(Math.max(min, Math.min(max, Math.round(item))));
    }
  }
  if (out.length === 0) return [...fallback];
  return out.slice(-maxItems);
}

function sanitizeSrsCards(val: unknown): Record<string, SrsCard> {
  const out: Record<string, SrsCard> = {};
  if (!isPlainObject(val)) return out;
  let count = 0;
  for (const key of Object.keys(val)) {
    if (count >= 500) break;
    if (FORBIDDEN_KEYS.has(key) || key.length === 0 || key.length > 64) continue;
    const raw = val[key];
    if (!isPlainObject(raw)) continue;
    const itemId = sanitizeString(raw.itemId, 64, key);
    out[key] = {
      itemId,
      repetitions: clampInt(raw.repetitions, 0, 10_000, 0),
      intervalDays: clampNum(raw.intervalDays, 0, 36_500, 1),
      easeFactor: clampNum(raw.easeFactor, 1.3, 5.0, 2.5),
      dueAt: clampInt(raw.dueAt, 0, 8_640_000_000_000_000, Date.now()),
      lastReviewedAt: clampInt(raw.lastReviewedAt, 0, 8_640_000_000_000_000, Date.now()),
      lapses: clampInt(raw.lapses, 0, 10_000, 0),
    };
    count += 1;
  }
  return out;
}

function sanitizeMoveClassification(val: unknown): MoveClassification | undefined {
  if (!isPlainObject(val)) return undefined;
  const quality = sanitizeEnum(val.quality, ALLOWED_MOVE_QUALITIES, 'good');
  return {
    quality,
    symbol: sanitizeString(val.symbol, 8, '✓'),
    color: sanitizeString(val.color, 32, 'var(--eq-good)'),
    accuracy: clampInt(val.accuracy, 0, 100, 80),
    cpLoss: clampInt(val.cpLoss, 0, 10_000, 0),
    winPctLoss: clampNum(val.winPctLoss, 0, 100, 0),
  };
}

function sanitizeMoveAnalyses(val: unknown): AnalyzedMoveRecord[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const out: AnalyzedMoveRecord[] = [];
  for (const raw of val) {
    if (out.length >= 400) break;
    if (!isPlainObject(raw)) continue;
    const san = sanitizeString(raw.san, 16, '');
    const uci = sanitizeString(raw.uci, 8, '');
    const fenAfter = sanitizeString(raw.fenAfter, 128, '');
    if (!san || !uci || !fenAfter) continue;
    const record: AnalyzedMoveRecord = {
      ply: clampInt(raw.ply, 0, 1000, out.length + 1),
      san,
      uci,
      fenAfter,
      evalWhiteCp: clampInt(raw.evalWhiteCp, -10_000, 10_000, 0),
      scoreDisplay: sanitizeString(raw.scoreDisplay, 16, '0.0'),
    };
    const classification = sanitizeMoveClassification(raw.classification);
    if (classification) record.classification = classification;
    if (typeof raw.bestMoveUci === 'string') {
      const bestMoveUci = sanitizeString(raw.bestMoveUci, 8, '');
      if (bestMoveUci) record.bestMoveUci = bestMoveUci;
    }
    out.push(record);
  }
  return out;
}

function sanitizeGameArchive(val: unknown): GameRecord[] {
  if (!Array.isArray(val)) return [];
  const out: GameRecord[] = [];
  for (const raw of val) {
    if (out.length >= 50) break;
    if (!isPlainObject(raw)) continue;
    const id = sanitizeString(raw.id, 64, `game_${out.length + 1}`);
    const record: GameRecord = {
      id,
      playedAt: clampInt(raw.playedAt, 0, 8_640_000_000_000_000, Date.now()),
      mode: sanitizeEnum(raw.mode, ALLOWED_GAME_MODES, 'stockfish'),
      playerColor: sanitizeEnum(raw.playerColor, ALLOWED_COLORS, 'w'),
      opponentName: sanitizeString(raw.opponentName, 48, 'Opponent'),
      opponentElo: clampInt(raw.opponentElo, 400, 3500, 1000),
      timeControlLabel: sanitizeString(raw.timeControlLabel, 32, '10 min'),
      result: sanitizeEnum(raw.result, ALLOWED_RESULTS, 'draw'),
      termination: sanitizeString(raw.termination, 64, 'finished'),
      accuracy: clampInt(raw.accuracy, 0, 100, 0),
      eloDelta: clampInt(raw.eloDelta, -500, 500, 0),
      pgn: typeof raw.pgn === 'string' ? raw.pgn.slice(0, 20_000) : '',
      finalFen: sanitizeString(raw.finalFen, 128, ''),
      movesCount: clampInt(raw.movesCount, 0, 1000, 0),
    };
    const analyses = sanitizeMoveAnalyses(raw.moveAnalyses);
    if (analyses) record.moveAnalyses = analyses;
    out.push(record);
  }
  return out;
}

function sanitizeBotId(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim().toLowerCase();
  return BOT_ID_RE.test(cleaned) ? cleaned : fallback;
}

function sanitizeVoiceRate(val: unknown, fallback = 1.0): number {
  return Math.round(clampNum(val, 0.75, 1.5, fallback) * 100) / 100;
}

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
    premoveEnabled: true,
    voiceVerbosity: 'off',
    voiceRate: 1.0,
    blindfoldMode: false,
    selectedBotId: DEFAULT_BOT_ID,
    coachLlmEnabled: true,
    maiaPriorEnabled: false,
    webGpuLlmEnabled: false,
    kokoroTtsEnabled: false,
    workersAiSummaryEnabled: false,
    elo: 800,
    ratingDeviation: 240,
    puzzleRd: 150,
    puzzleVolatility: 0.06,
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
    completedLessonIds: [],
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
      voiceVerbosity: sanitizeEnum(
        parsed.voiceVerbosity,
        ALLOWED_VOICE_VERBOSITIES,
        defaults.voiceVerbosity ?? 'off',
      ),
      voiceRate: sanitizeVoiceRate(parsed.voiceRate, defaults.voiceRate ?? 1.0),
      blindfoldMode:
        typeof parsed.blindfoldMode === 'boolean'
          ? parsed.blindfoldMode
          : Boolean(defaults.blindfoldMode),
      selectedBotId: sanitizeBotId(parsed.selectedBotId, defaults.selectedBotId ?? DEFAULT_BOT_ID),
      coachLlmEnabled:
        typeof parsed.coachLlmEnabled === 'boolean'
          ? parsed.coachLlmEnabled
          : defaults.coachLlmEnabled ?? true,
      maiaPriorEnabled:
        typeof parsed.maiaPriorEnabled === 'boolean' ? parsed.maiaPriorEnabled : false,
      webGpuLlmEnabled:
        typeof parsed.webGpuLlmEnabled === 'boolean' ? parsed.webGpuLlmEnabled : false,
      kokoroTtsEnabled:
        typeof parsed.kokoroTtsEnabled === 'boolean' ? parsed.kokoroTtsEnabled : false,
      workersAiSummaryEnabled:
        typeof parsed.workersAiSummaryEnabled === 'boolean'
          ? parsed.workersAiSummaryEnabled
          : false,
      completedLessonIds: sanitizeStringArray(parsed.completedLessonIds, 100, 64),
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
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_BACKUP_BYTES) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw, (key, value: unknown) =>
      FORBIDDEN_KEYS.has(key) ? undefined : value,
    );
    if (!isPlainObject(parsed)) return null;

    const candidate =
      'state' in parsed && isPlainObject(parsed.state) ? parsed.state : parsed;

    if (
      typeof candidate.elo !== 'number' ||
      !Number.isFinite(candidate.elo) ||
      typeof candidate.xp !== 'number' ||
      !Number.isFinite(candidate.xp)
    ) {
      return null;
    }

    const defaults = createDefaultState();
    const elo = clampInt(candidate.elo, 400, 2600, defaults.elo);
    const xp = clampInt(candidate.xp, 0, 5_000_000, defaults.xp);
    const level = clampInt(candidate.level, 1, 25_000, getLevelFromXp(xp));

    const rawSkills = isPlainObject(candidate.skills) ? candidate.skills : {};
    const rawMethodScores = isPlainObject(candidate.methodologyScores)
      ? candidate.methodologyScores
      : {};
    const rawMissions = isPlainObject(candidate.dailyMissions)
      ? candidate.dailyMissions
      : {};

    const sanitized: UserState = {
      version: CURRENT_VERSION,
      onboarded: typeof candidate.onboarded === 'boolean' ? candidate.onboarded : defaults.onboarded,
      name: sanitizeString(candidate.name, 24, defaults.name),
      locale: sanitizeEnum(candidate.locale, ALLOWED_LOCALES, defaults.locale),
      appTheme: sanitizeEnum(candidate.appTheme, ALLOWED_APP_THEMES, defaults.appTheme),
      boardTheme: sanitizeEnum(candidate.boardTheme, ALLOWED_BOARD_THEMES, defaults.boardTheme),
      soundEnabled:
        typeof candidate.soundEnabled === 'boolean'
          ? candidate.soundEnabled
          : defaults.soundEnabled,
      showCoordinates:
        typeof candidate.showCoordinates === 'boolean'
          ? candidate.showCoordinates
          : defaults.showCoordinates,
      premoveEnabled:
        typeof candidate.premoveEnabled === 'boolean'
          ? candidate.premoveEnabled
          : defaults.premoveEnabled,
      voiceVerbosity: sanitizeEnum(
        candidate.voiceVerbosity,
        ALLOWED_VOICE_VERBOSITIES,
        defaults.voiceVerbosity ?? 'off',
      ),
      voiceRate: sanitizeVoiceRate(candidate.voiceRate, defaults.voiceRate ?? 1.0),
      blindfoldMode:
        typeof candidate.blindfoldMode === 'boolean'
          ? candidate.blindfoldMode
          : Boolean(defaults.blindfoldMode),
      selectedBotId: sanitizeBotId(
        candidate.selectedBotId,
        defaults.selectedBotId ?? DEFAULT_BOT_ID,
      ),
      coachLlmEnabled:
        typeof candidate.coachLlmEnabled === 'boolean'
          ? candidate.coachLlmEnabled
          : defaults.coachLlmEnabled ?? true,
      maiaPriorEnabled:
        typeof candidate.maiaPriorEnabled === 'boolean' ? candidate.maiaPriorEnabled : false,
      webGpuLlmEnabled:
        typeof candidate.webGpuLlmEnabled === 'boolean' ? candidate.webGpuLlmEnabled : false,
      kokoroTtsEnabled:
        typeof candidate.kokoroTtsEnabled === 'boolean' ? candidate.kokoroTtsEnabled : false,
      workersAiSummaryEnabled:
        typeof candidate.workersAiSummaryEnabled === 'boolean'
          ? candidate.workersAiSummaryEnabled
          : false,
      elo,
      ratingDeviation: clampInt(candidate.ratingDeviation, 45, 350, defaults.ratingDeviation),
      puzzleRd: clampInt(candidate.puzzleRd, 45, 350, defaults.puzzleRd ?? 150),
      puzzleVolatility: clampNum(
        candidate.puzzleVolatility,
        0.03,
        0.15,
        defaults.puzzleVolatility ?? 0.06,
      ),
      xp,
      level,
      streak: clampInt(candidate.streak, 0, 10_000, defaults.streak),
      lastActiveDate: sanitizeDateKey(candidate.lastActiveDate, defaults.lastActiveDate),
      preferredMethodology: sanitizeEnum(
        candidate.preferredMethodology,
        ALLOWED_METHODOLOGIES,
        defaults.preferredMethodology,
      ),
      methodologyScores: {
        tactical: clampInt(rawMethodScores.tactical, 0, 100, defaults.methodologyScores.tactical),
        traps: clampInt(rawMethodScores.traps, 0, 100, defaults.methodologyScores.traps),
        woodpecker: clampInt(
          rawMethodScores.woodpecker,
          0,
          100,
          defaults.methodologyScores.woodpecker,
        ),
        positional: clampInt(
          rawMethodScores.positional,
          0,
          100,
          defaults.methodologyScores.positional,
        ),
      },
      completedNodes: sanitizeStringArray(candidate.completedNodes, 500, 64),
      completedPuzzles: sanitizeStringArray(candidate.completedPuzzles, 500, 64),
      completedLessonIds: sanitizeStringArray(candidate.completedLessonIds, 100, 64),
      srsCards: sanitizeSrsCards(candidate.srsCards),
      puzzleRushBest: clampInt(candidate.puzzleRushBest, 0, 500, defaults.puzzleRushBest),
      gamesPlayed: clampInt(candidate.gamesPlayed, 0, 1_000_000, defaults.gamesPlayed),
      wins: clampInt(candidate.wins, 0, 1_000_000, defaults.wins),
      draws: clampInt(candidate.draws, 0, 1_000_000, defaults.draws),
      losses: clampInt(candidate.losses, 0, 1_000_000, defaults.losses),
      skills: {
        tactics: clampInt(rawSkills.tactics, 0, 100, defaults.skills.tactics),
        openings: clampInt(rawSkills.openings, 0, 100, defaults.skills.openings),
        endgames: clampInt(rawSkills.endgames, 0, 100, defaults.skills.endgames),
        vision: clampInt(rawSkills.vision, 0, 100, defaults.skills.vision),
        precision: clampInt(rawSkills.precision, 0, 100, defaults.skills.precision),
      },
      dailyMissions: {
        dateKey: sanitizeDateKey(rawMissions.dateKey, defaults.dailyMissions.dateKey),
        puzzlesSolved: clampInt(rawMissions.puzzlesSolved, 0, 1000, 0),
        lessonDone: typeof rawMissions.lessonDone === 'boolean' ? rawMissions.lessonDone : false,
        aiGamePlayed:
          typeof rawMissions.aiGamePlayed === 'boolean' ? rawMissions.aiGamePlayed : false,
      },
      eloHistory: sanitizeNumberArray(candidate.eloHistory, 20, 400, 2600, [elo]),
      accuracyHistory: sanitizeNumberArray(
        candidate.accuracyHistory,
        20,
        0,
        100,
        defaults.accuracyHistory,
      ),
      gameArchive: sanitizeGameArchive(candidate.gameArchive),
    };

    if (typeof candidate.puzzleRating === 'number' && Number.isFinite(candidate.puzzleRating)) {
      sanitized.puzzleRating = clampInt(candidate.puzzleRating, 400, 2600, elo);
    }

    return sanitized;
  } catch {
    return null;
  }
}
