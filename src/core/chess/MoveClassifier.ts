import type {
  EngineScore,
  MoveClassification,
  PieceColor,
} from '../storage/types';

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
 * Lichess-calibrated sigmoid mapping White centipawns -> White win probability [0..100].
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
 */
export function classifyMove(params: {
  moverColor: PieceColor;
  playedUci: string;
  bestUci: string | null;
  scoreBeforeWhite: EngineScore;
  scoreAfterWhite: EngineScore;
  isTacticalStrike?: boolean;
}): MoveClassification {
  const {
    moverColor,
    playedUci,
    bestUci,
    scoreBeforeWhite,
    scoreAfterWhite,
    isTacticalStrike,
  } = params;

  const beforeCp = scoreToWhiteCp(scoreBeforeWhite);
  const afterCp = scoreToWhiteCp(scoreAfterWhite);

  const beforeForMover = moverColor === 'w' ? beforeCp : -beforeCp;
  const afterForMover = moverColor === 'w' ? afterCp : -afterCp;

  const winBefore = cpToWinPercent(beforeForMover);
  const winAfter = cpToWinPercent(afterForMover);

  const cpLoss = Math.max(0, beforeForMover - afterForMover);
  const winPctLoss = Math.max(0, winBefore - winAfter);

  const isEngineTop =
    bestUci !== null &&
    playedUci.slice(0, 4).toLowerCase() === bestUci.slice(0, 4).toLowerCase();

  // Accuracy formula calibrated to Lichess accuracy curve
  const rawAccuracy = Math.max(
    5,
    Math.min(100, Math.round(103.1668 * Math.exp(-0.04354 * winPctLoss) - 3.1669)),
  );

  if (isEngineTop && isTacticalStrike && winPctLoss <= 2) {
    return {
      quality: 'brilliant',
      symbol: '!!',
      color: '#0ea5a4',
      accuracy: 100,
      cpLoss: 0,
      winPctLoss: 0,
    };
  }

  if (isEngineTop || winPctLoss <= 2.5 || cpLoss <= 20) {
    return {
      quality: 'best',
      symbol: '!',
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
