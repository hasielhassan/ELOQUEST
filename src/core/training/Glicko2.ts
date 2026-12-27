/**
 * Mark Glickman's full Glicko-2 rating system solver.
 *
 * Shared across adaptive onboarding placement, live tactical puzzles, and PvP ratings.
 * Supports fractional outcomes in [0, 1] for partial credit and telemetry weighting.
 */

export const GLICKO2_SCALE = 173.7178;
export const GLICKO2_TAU = 0.5;
export const DEFAULT_GLICKO2_RATING = 1500;
export const DEFAULT_GLICKO2_RD = 350;
export const DEFAULT_GLICKO2_VOLATILITY = 0.06;

export interface Glicko2Rating {
  rating: number;
  rd: number;
  volatility: number;
}

/** Alias kept for backward compatibility with PlacementEngine consumers. */
export type Glicko2State = Glicko2Rating;

export interface Glicko2Opponent {
  opponentRating: number;
  opponentRd: number;
  /** Continuous outcome in [0, 1] (0 = loss, 0.5 = draw, 1 = win). */
  score: number;
}

/** Alias kept for backward compatibility with PlacementEngine consumers. */
export type Glicko2MatchOutcome = Glicko2Opponent;

export interface Glicko2UpdateBounds {
  minRating?: number;
  maxRating?: number;
  minRd?: number;
  maxRd?: number;
  minVolatility?: number;
  maxVolatility?: number;
  tau?: number;
}

export function glickoG(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

export function glickoE(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-glickoG(phiJ) * (mu - muJ)));
}

/**
 * Expected match score in (0, 1) for a player against an opponent in rating scale.
 */
export function expectedGlicko2Score(
  playerRating: number,
  opponentRating: number,
  opponentRd: number,
): number {
  const mu = (playerRating - 1500) / GLICKO2_SCALE;
  const muJ = (opponentRating - 1500) / GLICKO2_SCALE;
  const phiJ = Math.max(10, opponentRd) / GLICKO2_SCALE;
  return glickoE(mu, muJ, phiJ);
}

/**
 * Standard Mark Glickman Glicko-2 rating period update.
 * Uses the Illinois root-finding algorithm for volatility convergence.
 * Supports fractional scores in [0, 1] for partial credit and telemetry weighting.
 */
export function updateGlicko2(
  state: Glicko2Rating,
  outcomes: Glicko2Opponent[],
  bounds?: Glicko2UpdateBounds,
): Glicko2Rating {
  const minRating = bounds?.minRating ?? 450;
  const maxRating = bounds?.maxRating ?? 2350;
  const minRd = bounds?.minRd ?? 45;
  const maxRd = bounds?.maxRd ?? 350;
  const minVolatility = bounds?.minVolatility ?? 0.03;
  const maxVolatility = bounds?.maxVolatility ?? 0.15;
  const tau = bounds?.tau ?? GLICKO2_TAU;

  const mu = (state.rating - 1500) / GLICKO2_SCALE;
  const phi = state.rd / GLICKO2_SCALE;
  const sigma = state.volatility;

  if (outcomes.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    return {
      rating: state.rating,
      rd: Math.min(maxRd, phiStar * GLICKO2_SCALE),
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
    const score = Math.max(0, Math.min(1, o.score));
    vInv += gJ * gJ * eJ * (1 - eJ);
    deltaSum += gJ * (score - eJ);
  }

  const v = 1 / Math.max(1e-9, vInv);
  const delta = v * deltaSum;

  // Step 5: Volatility update via Illinois root-finding algorithm
  const a = Math.log(sigma * sigma);
  const tauSq = tau * tau;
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
    while (f(a - k * tau) < 0 && k < 50) {
      k += 1;
    }
    B = a - k * tau;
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

  const sigmaPrime = Math.min(maxVolatility, Math.max(minVolatility, Math.exp(A / 2)));
  const phiStar = Math.sqrt(phiSq + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * deltaSum;

  const nextRating = Math.max(
    minRating,
    Math.min(maxRating, muPrime * GLICKO2_SCALE + 1500),
  );
  const nextRd = Math.max(minRd, Math.min(maxRd, phiPrime * GLICKO2_SCALE));

  return {
    rating: nextRating,
    rd: nextRd,
    volatility: sigmaPrime,
  };
}

/**
 * Convenience single-match Glicko-2 update for live tactical puzzles and 1v1 PvP games.
 */
export function updateSingleMatchGlicko2(
  player: Glicko2Rating,
  opponent: { rating: number; rd: number },
  score: number,
  bounds?: Glicko2UpdateBounds,
): Glicko2Rating {
  const clampedScore = Math.max(0, Math.min(1, score));
  return updateGlicko2(
    player,
    [
      {
        opponentRating: opponent.rating,
        opponentRd: opponent.rd,
        score: clampedScore,
      },
    ],
    bounds,
  );
}
