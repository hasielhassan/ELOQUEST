/**
 * Glicko-2 Computerized Adaptive Testing (CAT) & Item Response Theory (IRT)
 * placement engine for ELOQUEST.
 *
 * - Runs adaptive selection in authentic Puzzle Rating space (600–2150) using
 *   Fisher Information + theme/color diversity weighting.
 * - Supports 2 tries per move with penalty, multi-move partial credit, and
 *   AFK-safe solve-time telemetry.
 * - Refines the final estimate via order-independent Bayesian MAP estimation,
 *   then maps Puzzle Rating -> realistic Game ELO via a calibrated offset.
 */

import type {
  DiagnosticTest,
  ExperienceLevel,
  Locale,
  PieceColor,
  PlayerSkills,
} from '../storage/types';

export const GLICKO2_SCALE = 173.7178;
export const GLICKO2_TAU = 0.5;

export const MIN_PLACEMENT_PUZZLES = 12;
export const MAX_PLACEMENT_PUZZLES = 15;
export const CONVERGENCE_RD_THRESHOLD = 102;
export const MAX_TRIES_PER_MOVE = 2;

export interface ExperienceOption {
  id: ExperienceLevel;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
  /** Starting prior in Puzzle Rating space (used to seed CAT). */
  puzzlePrior: number;
  /** Conservative starting Game ELO if the player clicks Quick Start. */
  quickStartGameElo: number;
}

export const EXPERIENCE_OPTIONS: ExperienceOption[] = [
  {
    id: 'new',
    label: { en: 'New to Chess', es: 'Nuevo en Ajedrez' },
    description: {
      en: 'Just learned the rules and piece moves',
      es: 'Recién aprendí las reglas y movimientos',
    },
    puzzlePrior: 720,
    quickStartGameElo: 480,
  },
  {
    id: 'beginner',
    label: { en: 'Casual / Beginner', es: 'Casual / Principiante' },
    description: {
      en: 'Play occasionally, learning basic tactics',
      es: 'Juego ocasionalmente, aprendiendo tácticas',
    },
    puzzlePrior: 1020,
    quickStartGameElo: 700,
  },
  {
    id: 'intermediate',
    label: { en: 'Intermediate', es: 'Intermedio' },
    description: {
      en: 'Around 900–1300 online, know forks & pins',
      es: 'Alrededor de 900–1300 online, domino tácticas',
    },
    puzzlePrior: 1340,
    quickStartGameElo: 960,
  },
  {
    id: 'club',
    label: { en: 'Club / Advanced', es: 'Club / Avanzado' },
    description: {
      en: '1300+ online or regular club/tournament play',
      es: '1300+ online o juego regular de club/torneo',
    },
    puzzlePrior: 1680,
    quickStartGameElo: 1250,
  },
];

export interface Glicko2State {
  rating: number;
  rd: number;
  volatility: number;
}

export interface Glicko2MatchOutcome {
  opponentRating: number;
  opponentRd: number;
  /** Continuous outcome in [0, 1]. */
  score: number;
}

export interface PlacementResponse {
  puzzleId: string;
  puzzleRating: number;
  puzzleRd: number;
  effectiveRating: number;
  skill: keyof PlayerSkills;
  motif: string;
  color: PieceColor;
  solved: boolean;
  skipped: boolean;
  playerPliesTotal: number;
  playerPliesCompleted: number;
  wrongMoves: number;
  solveTimeSec: number;
  medianTimeSec: number;
  /** Final weighted score in [0, 1] fed into Glicko-2 / MAP. */
  score: number;
}

export interface PlacementSummary {
  gameElo: number;
  gameRd: number;
  puzzleRating: number;
  puzzleRd: number;
  volatility: number;
  confidencePercent: number;
  totalPuzzles: number;
  cleanSolves: number;
  partialSolves: number;
  misses: number;
  avgSolveTimeSec: number;
  skills: PlayerSkills;
}

export function getExperienceOption(level: ExperienceLevel): ExperienceOption {
  return (
    EXPERIENCE_OPTIONS.find((o) => o.id === level) ?? EXPERIENCE_OPTIONS[1]
  );
}

export function createInitialGlicko2State(
  experience: ExperienceLevel,
): Glicko2State {
  const opt = getExperienceOption(experience);
  return {
    rating: opt.puzzlePrior,
    rd: 310,
    volatility: 0.06,
  };
}

function glickoG(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function glickoE(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-glickoG(phiJ) * (mu - muJ)));
}

/**
 * Standard Mark Glickman Glicko-2 rating period update.
 * Supports fractional scores in [0, 1] for partial credit and telemetry weighting.
 */
export function updateGlicko2(
  state: Glicko2State,
  outcomes: Glicko2MatchOutcome[],
): Glicko2State {
  const mu = (state.rating - 1500) / GLICKO2_SCALE;
  const phi = state.rd / GLICKO2_SCALE;
  const sigma = state.volatility;

  if (outcomes.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    return {
      rating: state.rating,
      rd: Math.min(350, phiStar * GLICKO2_SCALE),
      volatility: sigma,
    };
  }

  let vInv = 0;
  let deltaSum = 0;

  for (const o of outcomes) {
    const muJ = (o.opponentRating - 1500) / GLICKO2_SCALE;
    const phiJ = Math.max(10, o.opponentRd) / GLICKO2_SCALE;
    const gJ = glickoG(phiJ);
    const eJ = glickoE(mu, muJ, phiJ);
    vInv += gJ * gJ * eJ * (1 - eJ);
    deltaSum += gJ * (o.score - eJ);
  }

  const v = 1 / Math.max(1e-9, vInv);
  const delta = v * deltaSum;

  // Step 5: Volatility update via Illinois root-finding algorithm
  const a = Math.log(sigma * sigma);
  const tauSq = GLICKO2_TAU * GLICKO2_TAU;
  const phiSq = phi * phi;
  const deltaSq = delta * delta;

  const f = (x: number): number => {
    const ex = Math.exp(x);
    const num1 = ex * (deltaSq - phiSq - v - ex);
    const den1 = 2 * Math.pow(phiSq + v + ex, 2);
    return num1 / den1 - (x - a) / tauSq;
  };

  let A = a;
  let B: number;
  if (deltaSq > phiSq + v) {
    B = Math.log(deltaSq - phiSq - v);
  } else {
    let k = 1;
    while (f(a - k * GLICKO2_TAU) < 0 && k < 50) {
      k += 1;
    }
    B = a - k * GLICKO2_TAU;
  }

  let fA = f(A);
  let fB = f(B);
  const EPS = 1e-6;
  let iter = 0;
  while (Math.abs(B - A) > EPS && iter < 60) {
    iter += 1;
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }

  const sigmaPrime = Math.min(0.15, Math.max(0.03, Math.exp(A / 2)));
  const phiStar = Math.sqrt(phiSq + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * deltaSum;

  const nextRating = Math.max(
    450,
    Math.min(2350, muPrime * GLICKO2_SCALE + 1500),
  );
  const nextRd = Math.max(45, Math.min(350, phiPrime * GLICKO2_SCALE));

  return {
    rating: nextRating,
    rd: nextRd,
    volatility: sigmaPrime,
  };
}

/**
 * Extract side to move ('w' | 'b') from a FEN string.
 */
export function getFenTurn(fen: string): PieceColor {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'b' : 'w';
}

/**
 * Count how many moves the player must make in a puzzle's alternating UCI solution.
 * Solution indices 0, 2, 4... are player moves; 1, 3, 5... are opponent replies.
 */
export function countPlayerPlies(solution: string[]): number {
  return Math.ceil(solution.length / 2);
}

/**
 * Score a single placement puzzle attempt incorporating:
 * - 2-try penalty (2nd try grants reduced partial credit instead of full credit)
 * - Multi-move partial credit when early moves are found before missing later ones
 * - AFK-safe solve-time telemetry relative to puzzle medianTimeSec
 */
export function evaluatePlacementAttempt(params: {
  puzzle: DiagnosticTest;
  solved: boolean;
  skipped: boolean;
  playerPliesCompleted: number;
  wrongMoves: number;
  solveTimeSec: number;
}): { score: number; effectiveRating: number } {
  const {
    puzzle,
    solved,
    skipped,
    playerPliesCompleted,
    wrongMoves,
    solveTimeSec,
  } = params;
  const playerPliesTotal = countPlayerPlies(puzzle.solution);
  const median = Math.max(5, puzzle.medianTimeSec);
  const clampedTime = Math.max(1, Math.min(median * 4.5, solveTimeSec));
  const timeRatio = clampedTime / median;

  if (solved && !skipped) {
    if (wrongMoves === 0) {
      // Clean 1st-try solve across all plies
      if (timeRatio <= 0.65) {
        // Fast clean tactical sight -> modest rating bonus
        return { score: 1.0, effectiveRating: puzzle.rating + 45 };
      }
      if (timeRatio <= 1.8) {
        return { score: 1.0, effectiveRating: puzzle.rating };
      }
      // Smoothly taper slow solves down to a safe 0.80 floor (never counts as a fail)
      const slowFactor = Math.min(1, (timeRatio - 1.8) / 1.8);
      const score = Number((1.0 - slowFactor * 0.2).toFixed(3));
      return { score, effectiveRating: puzzle.rating };
    }

    if (wrongMoves === 1) {
      // Used the 2nd try once: meaningful penalty to prevent lucky-guess inflation
      const base = 0.36;
      const slowPenalty = timeRatio > 2.2 ? 0.05 : 0;
      return {
        score: Number(Math.max(0.28, base - slowPenalty).toFixed(3)),
        effectiveRating: puzzle.rating,
      };
    }

    // Multiple retries across a multi-move puzzle
    return { score: 0.2, effectiveRating: puzzle.rating };
  }

  // Failed or skipped: check multi-move partial credit
  const safeCompleted = Math.min(
    playerPliesCompleted,
    Math.max(0, playerPliesTotal - 1),
  );
  if (playerPliesTotal > 1 && safeCompleted > 0) {
    const progressRatio = safeCompleted / playerPliesTotal;
    const rawPartial = Math.min(0.52, 0.72 * progressRatio);
    // Discount if they also had an earlier wrong try on the plies they did complete
    const priorWrongDiscount = wrongMoves > 2 ? 0.75 : 1.0;
    return {
      score: Number((rawPartial * priorWrongDiscount).toFixed(3)),
      effectiveRating: puzzle.rating,
    };
  }

  return { score: 0.0, effectiveRating: puzzle.rating };
}

/**
 * Select the next placement puzzle maximizing Fisher Information around the
 * player's current estimated rating (~55% target solve probability) while
 * enforcing theme/skill diversity and White/Black perspective balance.
 */
export function selectNextPlacementPuzzle(
  pool: DiagnosticTest[],
  state: Glicko2State,
  history: PlacementResponse[],
): DiagnosticTest | null {
  const usedIds = new Set(history.map((h) => h.puzzleId));
  const candidates = pool.filter((p) => !usedIds.has(p.id));
  if (candidates.length === 0) return null;

  // Target ~54–56% solve probability: high Fisher Information + balanced feel
  const targetRating = state.rating - 30;
  const targetMu = (targetRating - 1500) / GLICKO2_SCALE;

  const skillCounts: Record<keyof PlayerSkills, number> = {
    tactics: 0,
    openings: 0,
    endgames: 0,
    vision: 0,
    precision: 0,
  };
  const motifCounts = new Map<string, number>();
  let whiteCount = 0;
  let blackCount = 0;

  for (const h of history) {
    skillCounts[h.skill] += 1;
    motifCounts.set(h.motif, (motifCounts.get(h.motif) ?? 0) + 1);
    if (h.color === 'w') whiteCount += 1;
    else blackCount += 1;
  }

  const last = history[history.length - 1];
  const avgSkillCount = history.length / 5;

  let bestPuzzle = candidates[0];
  let bestUtility = -Infinity;

  for (const p of candidates) {
    const muP = (p.rating - 1500) / GLICKO2_SCALE;
    const phiP = Math.max(20, p.rd) / GLICKO2_SCALE;
    const gP = glickoG(phiP);
    const prob = glickoE(targetMu, muP, phiP);
    // 1PL IRT / Glicko Fisher Information: g^2 * E * (1 - E)
    const fisherInfo = gP * gP * prob * (1 - prob);

    // Theme & skill diversity multiplier
    let diversity = 1.0;
    const sCount = skillCounts[p.skill];
    if (sCount < avgSkillCount) {
      diversity *= 1.28;
    } else if (sCount > avgSkillCount + 1) {
      diversity *= 0.72;
    }

    if (last && last.skill === p.skill) {
      diversity *= 0.7;
    }
    if (last && last.motif === p.motif) {
      diversity *= 0.5;
    }
    const mCount = motifCounts.get(p.motif) ?? 0;
    if (mCount >= 2) {
      diversity *= 0.65;
    }

    // Color balance (encourage mixing Black-to-move positions after puzzle 2)
    const color = getFenTurn(p.fen);
    if (history.length >= 2) {
      if (color === 'b' && blackCount < Math.floor(history.length / 3)) {
        diversity *= 1.18;
      } else if (color === 'w' && whiteCount < Math.floor(history.length / 2)) {
        diversity *= 1.08;
      }
    }

    // Tiny proximity tie-breaker so near-identical info prefers closest rating
    const distancePenalty = Math.exp(-Math.abs(p.rating - targetRating) / 650);
    const utility = fisherInfo * diversity * (0.85 + 0.15 * distancePenalty);

    if (utility > bestUtility) {
      bestUtility = utility;
      bestPuzzle = p;
    }
  }

  return bestPuzzle;
}

/**
 * Determine whether the adaptive test has converged and should finish.
 * Always asks at least MIN_PLACEMENT_PUZZLES (12) and at most MAX_PLACEMENT_PUZZLES (15).
 */
export function shouldStopPlacement(
  historyCount: number,
  currentRd: number,
  remainingPoolCount: number,
): boolean {
  if (remainingPoolCount <= 0) return true;
  if (historyCount >= MAX_PLACEMENT_PUZZLES) return true;
  if (
    historyCount >= MIN_PLACEMENT_PUZZLES &&
    currentRd <= CONVERGENCE_RD_THRESHOLD
  ) {
    return true;
  }
  return false;
}

/**
 * Order-independent Bayesian MAP refinement over the experience prior +
 * all observed placement puzzle outcomes.
 * Log-posterior is strictly concave -> Newton-Raphson finds the unique optimum.
 */
export function refinePlacementPosterior(
  prior: Glicko2State,
  history: PlacementResponse[],
  fallbackVolatility: number,
): Glicko2State {
  if (history.length === 0) return prior;

  // Use a generous prior RD (340) so actual puzzle evidence dominates self-report
  const mu0 = (prior.rating - 1500) / GLICKO2_SCALE;
  const phi0 = 340 / GLICKO2_SCALE;
  const priorPrec = 1 / (phi0 * phi0);

  let mu = mu0;
  for (let iter = 0; iter < 15; iter++) {
    let grad = -(mu - mu0) * priorPrec;
    let hess = -priorPrec;

    for (const h of history) {
      const muJ = (h.effectiveRating - 1500) / GLICKO2_SCALE;
      const phiJ = Math.max(20, h.puzzleRd) / GLICKO2_SCALE;
      const gJ = glickoG(phiJ);
      const eJ = glickoE(mu, muJ, phiJ);
      grad += gJ * (h.score - eJ);
      hess -= gJ * gJ * eJ * (1 - eJ);
    }

    const step = grad / hess;
    mu -= step;
    // Keep within reasonable Glicko-2 bounds during iteration
    mu = Math.max(-6.2, Math.min(5.2, mu));
    if (Math.abs(step) < 1e-6) break;
  }

  let totalPrec = priorPrec;
  for (const h of history) {
    const muJ = (h.effectiveRating - 1500) / GLICKO2_SCALE;
    const phiJ = Math.max(20, h.puzzleRd) / GLICKO2_SCALE;
    const gJ = glickoG(phiJ);
    const eJ = glickoE(mu, muJ, phiJ);
    totalPrec += gJ * gJ * eJ * (1 - eJ);
  }

  const postPhi = 1 / Math.sqrt(Math.max(1e-6, totalPrec));
  const refinedRating = Math.max(
    520,
    Math.min(2250, mu * GLICKO2_SCALE + 1500),
  );
  const refinedRd = Math.max(60, Math.min(310, postPhi * GLICKO2_SCALE));

  return {
    rating: refinedRating,
    rd: refinedRd,
    volatility: fallbackVolatility,
  };
}

/**
 * Calibrated Puzzle-Rating -> Game-ELO linear regression offset.
 * Tactical puzzle ratings typically sit 250–450 points above practical Rapid/Blitz ELO.
 *
 * Examples:
 *  700 puzzle ->  454 game ELO
 * 1000 puzzle ->  700 game ELO
 * 1300 puzzle ->  946 game ELO
 * 1600 puzzle -> 1192 game ELO
 * 1900 puzzle -> 1438 game ELO
 * 2150 puzzle -> 1643 game ELO
 */
export function puzzleRatingToGameElo(puzzleRating: number): number {
  const mapped = Math.round(0.82 * puzzleRating - 120);
  return Math.max(400, Math.min(1750, mapped));
}

/**
 * Derive realistic initial 5-axis skill scores from final Game ELO and
 * per-category performance residuals during placement.
 */
export function deriveInitialSkills(
  gameElo: number,
  puzzleRating: number,
  history: PlacementResponse[],
): PlayerSkills {
  // Base skill scales realistically with ELO (e.g., 500 -> 24, 900 -> 38, 1300 -> 54, 1650 -> 68)
  const baseSkill = Math.max(
    18,
    Math.min(74, Math.round((gameElo - 200) / 22)),
  );
  const mu = (puzzleRating - 1500) / GLICKO2_SCALE;

  const skillKeys: Array<keyof PlayerSkills> = [
    'tactics',
    'openings',
    'endgames',
    'vision',
    'precision',
  ];

  const result: PlayerSkills = {
    tactics: baseSkill,
    openings: baseSkill,
    endgames: baseSkill,
    vision: baseSkill,
    precision: baseSkill,
  };

  for (const key of skillKeys) {
    const items = history.filter((h) => h.skill === key);
    if (items.length === 0) continue;

    let residualSum = 0;
    for (const item of items) {
      const muJ = (item.puzzleRating - 1500) / GLICKO2_SCALE;
      const phiJ = Math.max(20, item.puzzleRd) / GLICKO2_SCALE;
      const expected = glickoE(mu, muJ, phiJ);
      residualSum += item.score - expected;
    }
    const avgResidual = residualSum / items.length;
    const adjustment = Math.round(avgResidual * 22);
    result[key] = Math.max(15, Math.min(85, baseSkill + adjustment));
  }

  // Blend overall 1st-try clean accuracy into precision
  if (history.length > 0) {
    const cleanRate =
      history.filter((h) => h.solved && h.wrongMoves === 0).length /
      history.length;
    const precisionFromRate = Math.round(20 + cleanRate * 55);
    result.precision = Math.max(
      15,
      Math.min(85, Math.round((result.precision + precisionFromRate) / 2)),
    );
  }

  return result;
}

/**
 * Produce the complete placement summary after finishing the adaptive test.
 */
export function finalizePlacement(
  experience: ExperienceLevel,
  sequentialState: Glicko2State,
  history: PlacementResponse[],
): PlacementSummary {
  const prior = createInitialGlicko2State(experience);
  const posterior = refinePlacementPosterior(
    prior,
    history,
    sequentialState.volatility,
  );

  const puzzleRating = Math.round(posterior.rating);
  const puzzleRd = Math.round(posterior.rd);
  const gameElo = puzzleRatingToGameElo(puzzleRating);
  const gameRd = Math.max(75, Math.min(260, Math.round(puzzleRd * 0.95)));

  // Convert RD (range ~65..310) into an intuitive confidence percentage (35%..92%)
  const confidencePercent = Math.max(
    35,
    Math.min(92, Math.round(105 - (gameRd - 50) * 0.28)),
  );

  const cleanSolves = history.filter(
    (h) => h.solved && h.wrongMoves === 0 && !h.skipped,
  ).length;
  const partialSolves = history.filter(
    (h) => h.score > 0 && !(h.solved && h.wrongMoves === 0 && !h.skipped),
  ).length;
  const misses = history.length - cleanSolves - partialSolves;
  const avgSolveTimeSec =
    history.length > 0
      ? Math.round(
          history.reduce((acc, h) => acc + h.solveTimeSec, 0) / history.length,
        )
      : 0;

  return {
    gameElo,
    gameRd,
    puzzleRating,
    puzzleRd,
    volatility: Number(posterior.volatility.toFixed(4)),
    confidencePercent,
    totalPuzzles: history.length,
    cleanSolves,
    partialSolves,
    misses,
    avgSolveTimeSec,
    skills: deriveInitialSkills(gameElo, puzzleRating, history),
  };
}
