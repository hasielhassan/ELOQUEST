/**
 * ELO calculation, XP leveling, and real calendar daily streak tracking.
 */

export function getTodayDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysBetweenDateKeys(olderKey: string, newerKey: string): number {
  if (!olderKey || !newerKey) return 0;
  const a = new Date(`${olderKey}T00:00:00Z`).getTime();
  const b = new Date(`${newerKey}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function computeNextStreak(
  currentStreak: number,
  lastActiveDate: string,
  todayKey: string = getTodayDateKey(),
): { streak: number; lastActiveDate: string } {
  if (!lastActiveDate) {
    return { streak: Math.max(1, currentStreak), lastActiveDate: todayKey };
  }
  const diff = daysBetweenDateKeys(lastActiveDate, todayKey);
  if (diff <= 0) {
    return { streak: Math.max(1, currentStreak), lastActiveDate };
  }
  if (diff === 1) {
    return { streak: currentStreak + 1, lastActiveDate: todayKey };
  }
  return { streak: 1, lastActiveDate: todayKey };
}

export const PROVISIONAL_RD_THRESHOLD = 95;
export const PROVISIONAL_GAMES_THRESHOLD = 5;

export function isProvisionalRating(
  ratingDeviation: number,
  gamesPlayed: number,
): boolean {
  return (
    ratingDeviation > PROVISIONAL_RD_THRESHOLD ||
    gamesPlayed < PROVISIONAL_GAMES_THRESHOLD
  );
}

/**
 * Shrinks Rating Deviation (RD) after each rated Stockfish game so a player's
 * provisional rating converges cleanly over their first 5–10 matches.
 */
export function updateRatingDeviationAfterGame(currentRd: number): number {
  const safeRd = Number.isFinite(currentRd) ? currentRd : 180;
  return Math.max(55, Math.round(safeRd * 0.84));
}

/**
 * Standard Elo rating update with provisional Glicko-2 RD / K-factor scaling
 * so newly placed players converge rapidly during their first 5 matches.
 */
export function calculateEloDelta(
  playerElo: number,
  opponentElo: number,
  result: 'win' | 'draw' | 'loss',
  gamesPlayed: number,
  ratingDeviation?: number,
): number {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const actual = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const rd = ratingDeviation ?? (gamesPlayed < 5 ? 160 : 80);
  let kFactor: number;
  if (gamesPlayed < PROVISIONAL_GAMES_THRESHOLD || rd > PROVISIONAL_RD_THRESHOLD) {
    // Provisional period: responsive K between 44 and 64 based on RD
    kFactor = Math.round(Math.min(64, Math.max(44, rd * 0.38)));
  } else if (gamesPlayed < 15) {
    kFactor = 36;
  } else if (gamesPlayed < 40) {
    kFactor = 28;
  } else {
    kFactor = 20;
  }
  return Math.round(kFactor * (actual - expected));
}

export const XP_PER_LEVEL = 250;

export function getLevelFromXp(xp: number): number {
  return Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
}

export function getXpProgressInLevel(xp: number): {
  level: number;
  current: number;
  needed: number;
  percent: number;
} {
  const level = getLevelFromXp(xp);
  const current = Math.max(0, xp) % XP_PER_LEVEL;
  return {
    level,
    current,
    needed: XP_PER_LEVEL,
    percent: Math.round((current / XP_PER_LEVEL) * 100),
  };
}

export function getPlayerTier(elo: number, locale: 'en' | 'es'): string {
  if (elo >= 2000) return locale === 'es' ? 'Candidato a Maestro' : 'Candidate Master';
  if (elo >= 1600) return locale === 'es' ? 'Experto de Club' : 'Club Expert';
  if (elo >= 1250) return locale === 'es' ? 'Club Avanzado' : 'Advanced Club';
  if (elo >= 950) return locale === 'es' ? 'Táctico en Ascenso' : 'Rising Tactician';
  return locale === 'es' ? 'Aprendiz Promesa' : 'Promising Amateur';
}
