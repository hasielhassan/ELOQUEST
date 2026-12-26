/**
 * Client-side 2-pass batch PGN Game Review orchestrator.
 *
 * Pass 1: Identifies ECO opening & contiguous book prefix, then runs `StockfishPool`
 *         across remaining non-terminal positions at depth 12, MultiPV 2.
 * Pass 2: Refines critical turning points (winPctLoss >= 7) at depth 16, MultiPV 2.
 *
 * Produces grounded per-ply MoveFacts, bilingual Tier 0 explanations, turning points,
 * and volatility-weighted CAPS accuracy without any backend dependency.
 */

import { Chess, type Square } from 'chess.js';
import type {
  EngineScore,
  MoveClassification,
  PieceColor,
  PromotionPiece,
} from '../storage/types';
import {
  classifyMove,
  computeCapsGameAccuracy,
  formatEngineScore,
  scoreToWhiteCp,
  type CapsAccuracySummary,
} from '../chess/MoveClassifier';
import {
  countBookPrefixPlies,
  identifyOpeningFromMoves,
  type OpeningMatch,
} from '../chess/OpeningsBook';
import {
  StockfishPool,
  type BatchEvaluateOptions,
  type BatchPositionRequest,
  type EngineAnalysis,
} from '../engine/StockfishPool';
import {
  detectSacrificeMove,
  extractMoveFacts,
  type MoveFacts,
} from './ChessFactExtractor';
import { narrateGameSummary, narrateMoveFacts } from './CoachAdvisor';

export interface ReviewProgress {
  phase: 'pass1' | 'pass2';
  done: number;
  total: number;
  /** Overall completion percentage in [0, 100]. */
  percent: number;
}

export interface BatchEvaluatorLike {
  evaluateBatch(
    positions: Array<BatchPositionRequest>,
    opts?: BatchEvaluateOptions,
  ): Promise<Map<number, EngineAnalysis>>;
  dispose?: () => void;
}

export interface GameReviewOptions {
  /** Pass 1 search depth (default 12). */
  pass1Depth?: number;
  /** Pass 2 turning-point refinement depth (default 16). */
  pass2Depth?: number;
  /** MultiPV lines per search (default 2, needed for PV1-PV2 Great move gap). */
  multiPV?: number;
  /** Win% loss threshold for Pass 2 refinement & turning point flagging (default 7). */
  turningPointWinLoss?: number;
  /** Optional player color for summary focus. */
  playerColor?: PieceColor;
  /** Progress callback across Pass 1 and Pass 2. */
  onProgress?: (progress: ReviewProgress) => void;
  /** Optional AbortSignal to cancel in-flight review cleanly. */
  signal?: AbortSignal;
  /** Optional externally managed StockfishPool or test evaluator. */
  pool?: BatchEvaluatorLike;
}

export interface ReviewedPly {
  ply: number;
  moverColor: PieceColor;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalWhiteCp: number;
  scoreDisplay: string;
  classification: MoveClassification;
  facts: MoveFacts;
  explanationEn: string;
  explanationEs: string;
  bestUci: string | null;
  bestSan: string | null;
  pvSan: string[];
  isTurningPoint: boolean;
}

export interface GameReviewResult {
  opening: OpeningMatch | null;
  plies: ReviewedPly[];
  caps: CapsAccuracySummary;
  turningPoints: number[];
  summaryEn: string;
  summaryEs: string;
}

interface ParsedPly {
  ply: number;
  moverColor: PieceColor;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  isCheckmateAfter: boolean;
  isDrawAfter: boolean;
}

const DEFAULT_START_SCORE: EngineScore = { type: 'cp', value: 20 };

function parsePgnToPlies(pgn: string): ParsedPly[] {
  const loader = new Chess();
  loader.loadPgn(pgn);
  const verboseMoves = loader.history({ verbose: true });

  // Replay from initial FEN (respecting custom FEN header if present)
  const headers = loader.getHeaders();
  const initialFen = headers.FEN;
  const replay = initialFen ? new Chess(initialFen) : new Chess();

  const plies: ParsedPly[] = [];
  for (let i = 0; i < verboseMoves.length; i++) {
    const m = verboseMoves[i];
    const fenBefore = replay.fen();
    const moved = replay.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
    if (!moved) break;
    const fenAfter = replay.fen();
    const promo = moved.promotion ?? '';
    plies.push({
      ply: i + 1,
      moverColor: moved.color as PieceColor,
      san: moved.san,
      uci: `${moved.from}${moved.to}${promo}`,
      fenBefore,
      fenAfter,
      isCheckmateAfter: replay.isCheckmate(),
      isDrawAfter: !replay.isCheckmate() && replay.isDraw(),
    });
  }

  return plies;
}

function getAnalysisTopScore(analysis?: EngineAnalysis): EngineScore | null {
  if (!analysis || analysis.lines.length === 0) return null;
  return analysis.lines[0].score;
}

function getAnalysisSecondBestCp(analysis?: EngineAnalysis): number | null {
  if (!analysis || analysis.lines.length < 2) return null;
  const second = analysis.lines.find((l) => l.multipv === 2) ?? analysis.lines[1];
  return second ? scoreToWhiteCp(second.score) : null;
}

function uciToSanOnFen(fen: string, uci: string | null): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const sim = new Chess(fen);
    const mv = sim.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined,
    });
    return mv ? mv.san : null;
  } catch {
    return null;
  }
}

function getTerminalScoreAfter(ply: ParsedPly): EngineScore | null {
  if (ply.isCheckmateAfter) {
    return {
      type: 'mate',
      value: ply.moverColor === 'w' ? 1 : -1,
    };
  }
  if (ply.isDrawAfter) {
    return { type: 'cp', value: 0 };
  }
  return null;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('Game review aborted');
    err.name = 'AbortError';
    throw err;
  }
}

/**
 * Runs a full 2-pass StockfishPool game review on a PGN string.
 */
export async function reviewPgnGame(
  pgn: string,
  options: GameReviewOptions = {},
): Promise<GameReviewResult> {
  const pass1Depth = options.pass1Depth ?? 12;
  const pass2Depth = options.pass2Depth ?? 16;
  const multiPV = Math.max(2, options.multiPV ?? 2);
  const turningPointWinLoss = options.turningPointWinLoss ?? 7;

  throwIfAborted(options.signal);

  const parsedPlies = parsePgnToPlies(pgn);
  if (parsedPlies.length === 0) {
    const emptyCaps = computeCapsGameAccuracy([], options.playerColor);
    return {
      opening: null,
      plies: [],
      caps: emptyCaps,
      turningPoints: [],
      summaryEn: narrateGameSummary(
        { opening: null, caps: emptyCaps, turningPoints: [], totalPlies: 0, playerColor: options.playerColor },
        'en',
      ),
      summaryEs: narrateGameSummary(
        { opening: null, caps: emptyCaps, turningPoints: [], totalPlies: 0, playerColor: options.playerColor },
        'es',
      ),
    };
  }

  const fensAfter = parsedPlies.map((p) => p.fenAfter);
  const sanMoves = parsedPlies.map((p) => p.san);

  // Step 1: Identify ECO opening & contiguous book prefix
  const opening = identifyOpeningFromMoves(sanMoves, fensAfter);
  const bookPrefixCount = countBookPrefixPlies(fensAfter);

  // Build position table indexed by plyIndex: 0 = initial FEN, k = fenAfter of ply k
  const positionFens = new Map<number, string>();
  positionFens.set(0, parsedPlies[0].fenBefore);
  for (const p of parsedPlies) {
    positionFens.set(p.ply, p.fenAfter);
  }

  // Collect all unique non-terminal positions needed for non-book plies in Pass 1
  const pass1PositionIndices = new Set<number>();
  for (const p of parsedPlies) {
    if (p.ply <= bookPrefixCount) continue;
    pass1PositionIndices.add(p.ply - 1);
    if (!p.isCheckmateAfter && !p.isDrawAfter) {
      pass1PositionIndices.add(p.ply);
    }
  }

  const pass1Requests: BatchPositionRequest[] = Array.from(pass1PositionIndices)
    .sort((a, b) => a - b)
    .map((posIdx) => ({
      ply: posIdx,
      fen: positionFens.get(posIdx)!,
      depth: pass1Depth,
      multiPV,
    }));

  const ownedPool = !options.pool;
  const evaluator: BatchEvaluatorLike = options.pool ?? new StockfishPool();

  try {
    // Pass 1: Batch evaluate all non-book positions at depth 12, MultiPV 2
    const evalMap = new Map<number, EngineAnalysis>();

    if (pass1Requests.length > 0) {
      const pass1Results = await evaluator.evaluateBatch(pass1Requests, {
        signal: options.signal,
        onProgress: (done, total) => {
          options.onProgress?.({
            phase: 'pass1',
            done,
            total,
            percent: Math.round((done / Math.max(1, total)) * 75),
          });
        },
      });
      for (const [k, v] of pass1Results) {
        evalMap.set(k, v);
      }
    }

    throwIfAborted(options.signal);

    // Preliminary classification to detect critical turning points (winPctLoss >= 7)
    const pass2PositionIndices = new Set<number>();
    for (const p of parsedPlies) {
      if (p.ply <= bookPrefixCount) continue;
      const beforeAnalysis = evalMap.get(p.ply - 1);
      const afterAnalysis = evalMap.get(p.ply);

      const scoreBeforeWhite =
        getAnalysisTopScore(beforeAnalysis) ?? DEFAULT_START_SCORE;
      const scoreAfterWhite =
        getTerminalScoreAfter(p) ??
        getAnalysisTopScore(afterAnalysis) ??
        scoreBeforeWhite;

      const bestUci =
        beforeAnalysis?.bestMove ?? beforeAnalysis?.lines[0]?.pv[0] ?? null;
      const secondBestCp = getAnalysisSecondBestCp(beforeAnalysis);
      const afterForMoverCp =
        p.moverColor === 'w'
          ? scoreToWhiteCp(scoreAfterWhite)
          : -scoreToWhiteCp(scoreAfterWhite);
      const isSacrifice = detectSacrificeMove(p.fenBefore, p.uci, afterForMoverCp);

      const prelim = classifyMove({
        moverColor: p.moverColor,
        playedUci: p.uci,
        bestUci,
        scoreBeforeWhite,
        scoreAfterWhite,
        secondBestCp,
        isSacrifice,
      });

      if (prelim.winPctLoss >= turningPointWinLoss) {
        pass2PositionIndices.add(p.ply - 1);
        if (!p.isCheckmateAfter && !p.isDrawAfter) {
          pass2PositionIndices.add(p.ply);
        }
      }
    }

    // Pass 2: Deepen critical turning points at depth 16, MultiPV 2
    const pass2Requests: BatchPositionRequest[] = Array.from(pass2PositionIndices)
      .sort((a, b) => a - b)
      .map((posIdx) => ({
        ply: posIdx,
        fen: positionFens.get(posIdx)!,
        depth: pass2Depth,
        multiPV,
      }));

    if (pass2Requests.length > 0) {
      const pass2Results = await evaluator.evaluateBatch(pass2Requests, {
        signal: options.signal,
        onProgress: (done, total) => {
          options.onProgress?.({
            phase: 'pass2',
            done,
            total,
            percent: 75 + Math.round((done / Math.max(1, total)) * 25),
          });
        },
      });
      for (const [k, v] of pass2Results) {
        evalMap.set(k, v);
      }
    } else {
      options.onProgress?.({
        phase: 'pass2',
        done: 0,
        total: 0,
        percent: 100,
      });
    }

    throwIfAborted(options.signal);

    // Final assembly: classify, extract grounded MoveFacts, narrate EN & ES
    const reviewedPlies: ReviewedPly[] = [];
    const turningPoints: number[] = [];

    for (const p of parsedPlies) {
      const isBook = p.ply <= bookPrefixCount;
      const beforeAnalysis = evalMap.get(p.ply - 1);
      const afterAnalysis = evalMap.get(p.ply);

      const scoreBeforeWhite: EngineScore = isBook
        ? DEFAULT_START_SCORE
        : (getAnalysisTopScore(beforeAnalysis) ?? DEFAULT_START_SCORE);
      const scoreAfterWhite: EngineScore = isBook
        ? DEFAULT_START_SCORE
        : (getTerminalScoreAfter(p) ??
          getAnalysisTopScore(afterAnalysis) ??
          scoreBeforeWhite);

      const evalBeforeWhiteCp = scoreToWhiteCp(scoreBeforeWhite);
      const evalAfterWhiteCp = scoreToWhiteCp(scoreAfterWhite);

      const bestUci = isBook
        ? p.uci
        : (beforeAnalysis?.bestMove ?? beforeAnalysis?.lines[0]?.pv[0] ?? null);
      const bestSan = isBook ? p.san : uciToSanOnFen(p.fenBefore, bestUci);
      const secondBestCp = isBook ? null : getAnalysisSecondBestCp(beforeAnalysis);
      const pvUci = isBook ? [] : (beforeAnalysis?.lines[0]?.pv ?? []);

      const afterForMoverCp =
        p.moverColor === 'w' ? evalAfterWhiteCp : -evalAfterWhiteCp;
      const isSacrifice = isBook
        ? false
        : detectSacrificeMove(p.fenBefore, p.uci, afterForMoverCp);

      const classification = classifyMove({
        moverColor: p.moverColor,
        playedUci: p.uci,
        bestUci,
        scoreBeforeWhite,
        scoreAfterWhite,
        isBook,
        secondBestCp,
        isSacrifice,
      });

      const isTurningPoint =
        !isBook && classification.winPctLoss >= turningPointWinLoss;
      if (isTurningPoint) {
        turningPoints.push(p.ply);
      }

      const factsEn = extractMoveFacts({
        fenBefore: p.fenBefore,
        fenAfter: p.fenAfter,
        playedUci: p.uci,
        playedSan: p.san,
        bestUci: bestUci ?? undefined,
        bestSan: bestSan ?? undefined,
        pvUci,
        evalBeforeCp: evalBeforeWhiteCp,
        evalAfterCp: evalAfterWhiteCp,
        quality: classification.quality,
        openingName: opening?.name,
      });

      const factsEs: MoveFacts = opening
        ? { ...factsEn, openingName: opening.nameEs }
        : factsEn;

      const explanationEn = narrateMoveFacts(factsEn, 'en');
      const explanationEs = narrateMoveFacts(factsEs, 'es');

      reviewedPlies.push({
        ply: p.ply,
        moverColor: p.moverColor,
        san: p.san,
        uci: p.uci,
        fenBefore: p.fenBefore,
        fenAfter: p.fenAfter,
        evalWhiteCp: evalAfterWhiteCp,
        scoreDisplay: isBook
          ? '0.0'
          : p.isCheckmateAfter
            ? '#'
            : formatEngineScore(scoreAfterWhite),
        classification,
        facts: factsEn,
        explanationEn,
        explanationEs,
        bestUci,
        bestSan,
        pvSan: factsEn.pvSan,
        isTurningPoint,
      });
    }

    const caps = computeCapsGameAccuracy(reviewedPlies, options.playerColor);
    const summaryInput = {
      opening,
      caps,
      turningPoints,
      totalPlies: reviewedPlies.length,
      playerColor: options.playerColor,
    };

    return {
      opening,
      plies: reviewedPlies,
      caps,
      turningPoints,
      summaryEn: narrateGameSummary(summaryInput, 'en'),
      summaryEs: narrateGameSummary(summaryInput, 'es'),
    };
  } finally {
    if (ownedPool) {
      evaluator.dispose?.();
    }
  }
}
