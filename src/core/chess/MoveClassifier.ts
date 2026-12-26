import type {
  EngineScore,
  MoveClassification,
  MoveQuality,
  PieceColor,
} from '../storage/types';

export type { EngineScore, MoveClassification, MoveQuality, PieceColor };

export interface ClassifyMoveParams {
  moverColor: PieceColor;
  playedUci: string;
  bestUci: string | null;
  scoreBeforeWhite: EngineScore;
  scoreAfterWhite: EngineScore;
  /** True when the move stays within known ECO opening book theory. */
  isBook?: boolean;
  /** Second-best engine move score in centipawns (White's perspective) from MultiPV >= 2. */
  secondBestCp?: number | null;
  /** Optional EngineScore equivalent of secondBestCp (White's perspective). */
  secondBestScoreWhite?: EngineScore | null;
  /** True when the move is a genuine material sacrifice (not a routine recapture/check). */
  isSacrifice?: boolean;
  /** @deprecated Legacy alias honored only when `isSacrifice` is undefined. */
  isTacticalStrike?: boolean;
}

export interface CapsMoveAnalysisInput {
  ply: number;
  moverColor?: PieceColor;
  evalWhiteCp: number;
  classification?: MoveClassification;
  accuracy?: number;
  quality?: MoveQuality;
}

export interface CapsAccuracySummary {
  whiteAccuracy: number;
  blackAccuracy: number;
  overallAccuracy: number;
  counts: Record<MoveQuality, number>;
  whiteCounts: Record<MoveQuality, number>;
  blackCounts: Record<MoveQuality, number>;
}

/**
 * Creates a zero-initialized count map for all 9 move quality buckets.
 */
export function createEmptyQualityCounts(): Record<MoveQuality, number> {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

/**
 * Converts a Stockfish score (always normalized to White's perspective)
 * into a centipawn integer suitable for math and charts.
 */
export function scoreToWhiteCp(score: EngineScore): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 10000 - score.value * 10;
    if (score.value < 0) return -10000 - score.value * 10;
    return 0;
  }
  return score.value;
}

/**
 * Lichess-calibrated sigmoid mapping centipawns -> win probability [0..100].
 */
export function cpToWinPercent(whiteCp: number): number {
  const clamped = Math.max(-2000, Math.min(2000, whiteCp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Formats an EngineScore from White's perspective (e.g. "+1.4", "-0.6", "M3", "-M2").
 */
export function formatEngineScore(score: EngineScore): string {
  if (score.type === 'mate') {
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const rounded = Math.round(score.value / 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const sign = normalized > 0 ? '+' : '';
  return `${sign}${normalized.toFixed(1)}`;
}

/**
 * Computes move quality classification from genuine Stockfish evaluation before & after the move.
 * Scores must already be normalized to White's perspective.
 *
 * Quality scale (9 tiers):
 *  - book: opening theory move inside ECO catalog
 *  - brilliant: top engine move AND genuine sacrifice (never routine recaptures/checks)
 *  - great: only good move (PV1-PV2 gap >= 150 cp or >= 15% win%)
 *  - best: matches top engine move or <= 2.5% win loss / <= 20 cp loss
 *  - good: <= 7.5% win loss / <= 65 cp loss
 *  - miss: missed winning tactical opportunity while remaining non-losing
 *  - inaccuracy: <= 15% win loss / <= 150 cp loss
 *  - mistake: <= 26% win loss / <= 300 cp loss
 *  - blunder: > 26% win loss and > 300 cp loss
 */
export function classifyMove(params: ClassifyMoveParams): MoveClassification {
  const {
    moverColor,
    playedUci,
    bestUci,
    scoreBeforeWhite,
    scoreAfterWhite,
    isBook,
    secondBestCp,
    secondBestScoreWhite,
    isSacrifice,
    isTacticalStrike,
  } = params;

  if (isBook) {
    return {
      quality: 'book',
      symbol: '📖',
      color: '#8b6f4e',
      accuracy: 100,
      cpLoss: 0,
      winPctLoss: 0,
    };
  }

  const beforeCp = scoreToWhiteCp(scoreBeforeWhite);
  const afterCp = scoreToWhiteCp(scoreAfterWhite);

  const beforeForMover = moverColor === 'w' ? beforeCp : -beforeCp;
  const afterForMover = moverColor === 'w' ? afterCp : -afterCp;

  const winBefore = cpToWinPercent(beforeForMover);
  const winAfter = cpToWinPercent(afterForMover);

  const cpLoss = Math.max(0, beforeForMover - afterForMover);
  const winPctLoss = Math.max(0, winBefore - winAfter);

  const cleanPlayed = playedUci.trim().toLowerCase();
  const cleanBest = bestUci ? bestUci.trim().toLowerCase() : null;
  const isEngineTop =
    cleanBest !== null &&
    (cleanPlayed === cleanBest ||
      (cleanPlayed.length === 4 &&
        cleanBest.length === 4 &&
        cleanPlayed === cleanBest) ||
      (cleanPlayed.length >= 4 &&
        cleanBest.length >= 4 &&
        cleanPlayed.slice(0, 4) === cleanBest.slice(0, 4) &&
        cleanPlayed.slice(4, 5) === cleanBest.slice(4, 5)));

  // Accuracy formula calibrated to Lichess accuracy curve
  const rawAccuracy = Math.max(
    5,
    Math.min(100, Math.round(103.1668 * Math.exp(-0.04354 * winPctLoss) - 3.1669)),
  );

  // Genuine sacrifice check: explicit `isSacrifice` always overrides legacy `isTacticalStrike`
  const genuineSacrifice =
    typeof isSacrifice === 'boolean' ? isSacrifice : Boolean(isTacticalStrike);

  if (isEngineTop && genuineSacrifice && winPctLoss <= 2 && afterForMover >= -50) {
    return {
      quality: 'brilliant',
      symbol: '!!',
      color: '#0ea5a4',
      accuracy: 100,
      cpLoss: 0,
      winPctLoss: 0,
    };
  }

  // Compute PV1 - PV2 gap when MultiPV >= 2 second-best score is supplied
  const resolvedSecondWhiteCp =
    typeof secondBestCp === 'number' && Number.isFinite(secondBestCp)
      ? secondBestCp
      : secondBestScoreWhite
        ? scoreToWhiteCp(secondBestScoreWhite)
        : null;

  if (
    resolvedSecondWhiteCp !== null &&
    (isEngineTop || (winPctLoss <= 2.5 && cpLoss <= 20)) &&
    afterForMover >= -150
  ) {
    const secondForMover =
      moverColor === 'w' ? resolvedSecondWhiteCp : -resolvedSecondWhiteCp;
    const pvGapCp = beforeForMover - secondForMover;
    const pvGapWin = winBefore - cpToWinPercent(secondForMover);

    if (pvGapCp >= 150 || pvGapWin >= 15) {
      return {
        quality: 'great',
        symbol: '!',
        color: '#3b82f6',
        accuracy: Math.max(98, rawAccuracy),
        cpLoss: isEngineTop ? 0 : cpLoss,
        winPctLoss: isEngineTop ? 0 : winPctLoss,
      };
    }
  }

  if (isEngineTop || winPctLoss <= 2.5 || cpLoss <= 20) {
    return {
      quality: 'best',
      symbol: '★',
      color: '#2f855a',
      accuracy: Math.max(96, rawAccuracy),
      cpLoss,
      winPctLoss,
    };
  }

  if (winPctLoss <= 7.5 || cpLoss <= 65) {
    return {
      quality: 'good',
      symbol: '✓',
      color: '#54856f',
      accuracy: rawAccuracy,
      cpLoss,
      winPctLoss,
    };
  }

  // Missed tactical win: mover held a winning edge, dropped major equity, yet stayed non-losing
  const hadWinningChance = beforeForMover >= 200 || winBefore >= 65;
  const droppedSignificantEdge = winPctLoss >= 12 || cpLoss >= 150;
  const remainsNonLosing = afterForMover >= -50 && winAfter >= 45;

  if (hadWinningChance && droppedSignificantEdge && remainsNonLosing) {
    return {
      quality: 'miss',
      symbol: '×',
      color: '#e07a5f',
      accuracy: rawAccuracy,
      cpLoss,
      winPctLoss,
    };
  }

  if (winPctLoss <= 15 || cpLoss <= 150) {
    return {
      quality: 'inaccuracy',
      symbol: '?!',
      color: '#d9822b',
      accuracy: rawAccuracy,
      cpLoss,
      winPctLoss,
    };
  }

  if (winPctLoss <= 26 || cpLoss <= 300) {
    return {
      quality: 'mistake',
      symbol: '?',
      color: '#e06d3b',
      accuracy: rawAccuracy,
      cpLoss,
      winPctLoss,
    };
  }

  return {
    quality: 'blunder',
    symbol: '??',
    color: '#d64545',
    accuracy: rawAccuracy,
    cpLoss,
    winPctLoss,
  };
}

export function computeAverageAccuracy(accuracies: number[]): number {
  if (accuracies.length === 0) return 0;
  const sum = accuracies.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / accuracies.length);
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  let sqSum = 0;
  for (const v of values) {
    const diff = v - mean;
    sqSum += diff * diff;
  }
  return Math.sqrt(sqSum / values.length);
}

function computeSideCaps(entries: Array<{ accuracy: number; weight: number }>): number {
  if (entries.length === 0) return 0;

  let weightedSum = 0;
  let totalWeight = 0;
  let reciprocalSum = 0;

  for (const item of entries) {
    const clampedAcc = Math.max(1, Math.min(100, item.accuracy));
    weightedSum += clampedAcc * item.weight;
    totalWeight += item.weight;
    reciprocalSum += 1 / clampedAcc;
  }

  const weightedMean = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const harmonicMean = entries.length / Math.max(1e-9, reciprocalSum);

  // Lichess/CAPS blend: average of volatility-weighted arithmetic mean and harmonic mean
  return Math.max(0, Math.min(100, Math.round((weightedMean + harmonicMean) / 2)));
}

/**
 * Computes Lichess-calibrated volatility-weighted CAPS game accuracy and per-quality counts.
 * Sharp tactical positions receive higher volatility weights than quiet or already-decided plies,
 * and harmonic blending penalizes severe blunders more accurately than a flat mean.
 */
export function computeCapsGameAccuracy(
  analyses: CapsMoveAnalysisInput[],
  side?: PieceColor,
): CapsAccuracySummary {
  const counts = createEmptyQualityCounts();
  const whiteCounts = createEmptyQualityCounts();
  const blackCounts = createEmptyQualityCounts();

  if (analyses.length === 0) {
    return {
      whiteAccuracy: 0,
      blackAccuracy: 0,
      overallAccuracy: 0,
      counts,
      whiteCounts,
      blackCounts,
    };
  }

  // Build White win% series including initial 50% baseline before ply 1
  const winSeries: number[] = [50];
  for (const item of analyses) {
    winSeries.push(cpToWinPercent(item.evalWhiteCp));
  }

  // Window size matching Lichess accuracy volatility estimator: clamp(round(N/10), 2, 8)
  const windowSize = Math.max(2, Math.min(8, Math.round(analyses.length / 10)));

  const whiteEntries: Array<{ accuracy: number; weight: number }> = [];
  const blackEntries: Array<{ accuracy: number; weight: number }> = [];
  const allEntries: Array<{ accuracy: number; weight: number }> = [];

  for (let i = 0; i < analyses.length; i++) {
    const item = analyses[i];
    const moverColor: PieceColor = item.moverColor ?? (item.ply % 2 === 1 ? 'w' : 'b');
    const quality = item.classification?.quality ?? item.quality;
    const accuracy =
      item.classification?.accuracy ??
      (typeof item.accuracy === 'number' && Number.isFinite(item.accuracy)
        ? item.accuracy
        : 100);

    if (quality) {
      counts[quality] += 1;
      if (moverColor === 'w') {
        whiteCounts[quality] += 1;
      } else {
        blackCounts[quality] += 1;
      }
    }

    // Extract sliding window of win percentages centered/trailing around ply i+1
    const endIdx = Math.min(winSeries.length, i + 2);
    const startIdx = Math.max(0, endIdx - windowSize);
    const slice = winSeries.slice(startIdx, endIdx);
    const volatility = stdDev(slice);
    const weight = Math.max(0.5, Math.min(12, volatility));

    const entry = { accuracy, weight };
    allEntries.push(entry);
    if (moverColor === 'w') {
      whiteEntries.push(entry);
    } else {
      blackEntries.push(entry);
    }
  }

  const whiteAccuracy = computeSideCaps(whiteEntries);
  const blackAccuracy = computeSideCaps(blackEntries);
  const overallAccuracy =
    side === 'w'
      ? whiteAccuracy
      : side === 'b'
        ? blackAccuracy
        : computeSideCaps(allEntries);

  return {
    whiteAccuracy,
    blackAccuracy,
    overallAccuracy,
    counts,
    whiteCounts,
    blackCounts,
  };
}
