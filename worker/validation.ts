/**
 * Pure domain validation helpers for ELOQUEST cloud profiles and leaderboard check-ins.
 * Shared across Worker handlers and unit tests.
 */

export interface StoredPlayerSnapshot {
  trainingElo: number;
  trainingRd: number;
  xp: number;
  weeklyXp: number;
  weekKey: string;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  lastCheckinAt: number;
}

export interface IncomingCheckinPayload {
  trainingElo: number;
  trainingRd: number;
  xp: number;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface ValidatedCheckinResult {
  trainingElo: number;
  trainingRd: number;
  xp: number;
  weeklyXp: number;
  weekKey: string;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  xpAwardedThisCheckin: number;
  clamped: boolean;
  note?: string;
}

/**
 * Sanitizes a user-chosen public display name (nickname).
 * Allows duplicate display names because every cloud player also has a unique #tag badge.
 */
export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  // Strip control characters and collapse runs of whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'Player';
}

export function isValidDisplayNameInput(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 && cleaned.length <= 24;
}

/**
 * Computes UTC ISO week key (e.g., '2026-W52') for weekly league resets.
 */
export function getIsoWeekKey(nowMs = Date.now()): string {
  const date = new Date(nowMs);
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export const CHECKIN_MIN_INTERVAL_MS = 10_000; // 10s soft anti-spam guard
const MAX_INITIAL_XP_SYNC = 1500;
const MAX_XP_PER_CHECKIN = 600;
const MAX_ELO_DRIFT_PER_CHECKIN = 120;
const MAX_GAMES_DELTA_PER_CHECKIN = 10;

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Validates and bounds an optional client Academy/Training check-in against the server record.
 * Prevents tampered JSON backups (e.g. xp: 999999 or elo: 2600) from hijacking the weekly league
 * while letting genuine offline training sessions sync smoothly.
 */
export function validateCheckinDelta(
  existing: StoredPlayerSnapshot,
  incoming: IncomingCheckinPayload,
  nowMs = Date.now(),
): ValidatedCheckinResult {
  const currentWeek = getIsoWeekKey(nowMs);
  const isFirstCheckin = existing.lastCheckinAt === 0;
  const baseWeeklyXp = existing.weekKey === currentWeek ? existing.weeklyXp : 0;

  let clamped = false;
  const notes: string[] = [];

  const targetXp = clampInt(incoming.xp, existing.xp, 5_000_000, existing.xp);
  const rawXpGain = Math.max(0, targetXp - existing.xp);
  const xpCap = isFirstCheckin ? MAX_INITIAL_XP_SYNC : MAX_XP_PER_CHECKIN;
  let awardedXp = rawXpGain;
  if (rawXpGain > xpCap) {
    awardedXp = xpCap;
    clamped = true;
    notes.push(`XP sync capped to +${xpCap} per check-in`);
  }

  const targetElo = clampInt(incoming.trainingElo, 400, 2600, existing.trainingElo);
  let nextElo = targetElo;
  if (!isFirstCheckin) {
    const eloDiff = targetElo - existing.trainingElo;
    if (Math.abs(eloDiff) > MAX_ELO_DRIFT_PER_CHECKIN) {
      nextElo =
        existing.trainingElo +
        Math.sign(eloDiff) * MAX_ELO_DRIFT_PER_CHECKIN;
      clamped = true;
      notes.push(`Training Elo delta bounded to ±${MAX_ELO_DRIFT_PER_CHECKIN}`);
    }
  } else if (targetElo > 2100) {
    nextElo = 2100;
    clamped = true;
    notes.push('Initial training Elo sync capped at 2100');
  }

  const nextRd = clampInt(incoming.trainingRd, 45, 350, existing.trainingRd);

  // Validate W/D/L counts monotonically with a per-check-in cap
  const incWins = Math.max(0, clampInt(incoming.wins, 0, 100_000, existing.wins) - existing.wins);
  const incDraws = Math.max(0, clampInt(incoming.draws, 0, 100_000, existing.draws) - existing.draws);
  const incLosses = Math.max(0, clampInt(incoming.losses, 0, 100_000, existing.losses) - existing.losses);
  const totalGameDelta = incWins + incDraws + incLosses;
  const gameCap = isFirstCheckin ? 50 : MAX_GAMES_DELTA_PER_CHECKIN;

  let nextWins = existing.wins + incWins;
  let nextDraws = existing.draws + incDraws;
  let nextLosses = existing.losses + incLosses;

  if (totalGameDelta > gameCap) {
    const scale = gameCap / totalGameDelta;
    nextWins = existing.wins + Math.round(incWins * scale);
    nextDraws = existing.draws + Math.round(incDraws * scale);
    nextLosses = existing.losses + Math.round(incLosses * scale);
    clamped = true;
  }

  const nextGamesPlayed = Math.max(
    existing.gamesPlayed,
    nextWins + nextDraws + nextLosses,
  );

  return {
    trainingElo: nextElo,
    trainingRd: nextRd,
    xp: existing.xp + awardedXp,
    weeklyXp: baseWeeklyXp + awardedXp,
    weekKey: currentWeek,
    gamesPlayed: nextGamesPlayed,
    wins: nextWins,
    draws: nextDraws,
    losses: nextLosses,
    xpAwardedThisCheckin: awardedXp,
    clamped,
    note: notes.length > 0 ? notes.join('; ') : undefined,
  };
}
