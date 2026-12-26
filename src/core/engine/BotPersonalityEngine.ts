import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { lookupBotBookMove, MAX_BOT_BOOK_PLIES } from '../../data/bots/openingBooks';
import type { BotProfile } from '../../data/bots/types';
import type { EngineLine, PieceColor } from '../storage/types';
import { getTurnFromFen, stockfishService } from './StockfishService';

/**
 * Normalized candidate move line from a MultiPV engine evaluation.
 * Scores are expressed from the side-to-move's perspective (positive = better for mover).
 */
export interface EngineCandidateLine {
  uci: string;
  cp: number;
  mate?: number | null;
  pv?: string[];
  depth?: number;
  multipv?: number;
}

/**
 * Optional neural/human move prior hook (e.g., Maia-2 ONNX in Stage P3).
 * Returns a map of lowercase UCI move -> probability in [0, 1], or null to skip.
 */
export type ExternalMovePriorFn = (
  fen: string,
  legalUcis: string[],
  targetElo: number,
) => Promise<Record<string, number> | null>;

export interface CandidateFeatureBreakdown {
  isCheck: boolean;
  isCheckmate: boolean;
  isCapture: boolean;
  isExchange: boolean;
  isQueenTrade: boolean;
  isRecapture: boolean;
  isCastling: boolean;
  isPromotion: boolean;
  isQuietCenterControl: boolean;
  isDevelopment: boolean;
  isPawnPush: boolean;
  isSacrificeLike: boolean;
  kingRingAttacks: number;
  kingRingAttackDelta: number;
  isEndgameSimplification: boolean;
  cpLoss: number;
}

export interface CandidateScoreResult {
  uci: string;
  cp: number;
  cpLoss: number;
  personalityBonus: number;
  enginePenalty: number;
  priorBonus: number;
  totalScore: number;
  features: CandidateFeatureBreakdown;
}

export interface BotMoveSelection {
  uci: string;
  san: string | null;
  source: 'book' | 'engine' | 'fallback';
  cp: number | null;
  cpLoss: number;
  candidateSpreadCp: number;
  isRecapture: boolean;
  thinkDelayMs: number;
  scoredCandidates: CandidateScoreResult[];
}

export interface SelectBotMoveOptions {
  uciHistory?: string[];
  evaluateCandidates?: (
    fen: string,
    depth: number,
    multiPV: number,
  ) => Promise<EngineCandidateLine[]>;
  externalPrior?: ExternalMovePriorFn;
  rng?: () => number;
}

export interface BotThinkDelayContext {
  fromBook: boolean;
  isRecapture: boolean;
  candidateSpreadCp: number;
  rng?: () => number;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CORE_CENTER_SQUARES = new Set<string>(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER_SQUARES = new Set<string>([
  'c3', 'd3', 'e3', 'f3',
  'c4', 'd4', 'e4', 'f4',
  'c5', 'd5', 'e5', 'f5',
  'c6', 'd6', 'e6', 'f6',
]);

const FILES = 'abcdefgh';
const RANKS = '12345678';
const MATE_BASE_CP = 10_000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function parseUci(uci: string): {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
} | null {
  const clean = uci.trim().toLowerCase();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(clean)) return null;
  return {
    from: clean.slice(0, 2) as Square,
    to: clean.slice(2, 4) as Square,
    promotion: (clean[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
  };
}

function applyUciMove(chess: Chess, uci: string) {
  const parsed = parseUci(uci);
  if (!parsed) return null;
  try {
    return chess.move(parsed);
  } catch {
    return null;
  }
}

function inferPlyCount(fen: string, uciHistory?: string[]): number {
  if (uciHistory && uciHistory.length > 0) return uciHistory.length;
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === 'b' ? 1 : 0;
  const fullmove = Math.max(1, parseInt(parts[5] ?? '1', 10) || 1);
  return (fullmove - 1) * 2 + turn;
}

function findKingSquare(chess: Chess, color: PieceColor): Square | null {
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'k' && cell.color === color) {
        return cell.square;
      }
    }
  }
  return null;
}

function getKingRingSquares(kingSq: Square): Square[] {
  const fileIdx = FILES.indexOf(kingSq[0]);
  const rankIdx = RANKS.indexOf(kingSq[1]);
  const ring: Square[] = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const nf = fileIdx + df;
      const nr = rankIdx + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        ring.push(`${FILES[nf]}${RANKS[nr]}` as Square);
      }
    }
  }
  return ring;
}

function countKingRingAttacks(
  chess: Chess,
  enemyKingSq: Square | null,
  attackerColor: PieceColor,
): number {
  if (!enemyKingSq) return 0;
  let count = 0;
  for (const sq of getKingRingSquares(enemyKingSq)) {
    if (chess.isAttacked(sq, attackerColor)) {
      count += 1;
    }
  }
  return count;
}

function computeNonKingMaterial(chess: Chess): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type !== 'k') {
        total += PIECE_VALUES[cell.type];
      }
    }
  }
  return total;
}

function getLastMoveDestination(uciHistory?: string[]): string | null {
  if (!uciHistory || uciHistory.length === 0) return null;
  const last = uciHistory[uciHistory.length - 1]?.trim().toLowerCase();
  if (!last || last.length < 4) return null;
  return last.slice(2, 4);
}

function isObviousHangingPieceBlunder(
  before: Chess,
  uci: string,
  cpLoss: number,
): boolean {
  if (cpLoss < 200) return false;
  const after = new Chess(before.fen());
  const move = applyUciMove(after, uci);
  if (!move) return true;
  if (after.isCheckmate()) return false;

  const movedValue = PIECE_VALUES[move.piece];
  if (movedValue < 3) return false; // Pawn inaccuracies are natural human errors.

  const capturedValue = move.captured ? PIECE_VALUES[move.captured] : 0;
  const mover = move.color;
  const opponent: PieceColor = mover === 'w' ? 'b' : 'w';

  const oppAttackers = after.attackers(move.to, opponent);
  if (oppAttackers.length === 0) return false;

  const myDefenders = after.attackers(move.to, mover);

  let minOpponentAttackerValue = 99;
  for (const sq of oppAttackers) {
    const piece = after.get(sq);
    if (piece) {
      minOpponentAttackerValue = Math.min(
        minOpponentAttackerValue,
        PIECE_VALUES[piece.type],
      );
    }
  }

  const dropsToCheaperAttacker =
    minOpponentAttackerValue < movedValue && capturedValue + 1 < movedValue;
  const dropsUndefendedPiece =
    myDefenders.length === 0 && capturedValue + 1 < movedValue;

  return dropsToCheaperAttacker || dropsUndefendedPiece;
}

/**
 * Converts Stockfish `EngineLine[]` (White-perspective scores from UciParser)
 * into side-to-move `EngineCandidateLine[]`.
 */
export function engineLinesToCandidates(
  lines: readonly EngineLine[],
  turn: PieceColor,
): EngineCandidateLine[] {
  const sign = turn === 'b' ? -1 : 1;
  const byUci = new Map<string, EngineCandidateLine>();

  for (const line of lines) {
    const firstMove = line.pv[0]?.trim().toLowerCase();
    if (!firstMove) continue;

    let cp: number;
    let mate: number | null = null;
    if (line.score.type === 'mate') {
      mate = line.score.value * sign;
      cp =
        mate > 0
          ? MATE_BASE_CP - Math.min(99, mate) * 20
          : -MATE_BASE_CP + Math.min(99, Math.abs(mate)) * 20;
    } else {
      cp = line.score.value * sign;
    }

    const existing = byUci.get(firstMove);
    if (!existing || cp > existing.cp) {
      byUci.set(firstMove, {
        uci: firstMove,
        cp,
        mate,
        pv: line.pv,
        depth: line.depth,
        multipv: line.multipv,
      });
    }
  }

  return Array.from(byUci.values()).sort((a, b) => b.cp - a.cp);
}

/**
 * Filters candidate moves according to the bot's Elo centipawn-loss tolerance
 * and guards against absurd 1-ply hanging-piece blunders above 1200 Elo.
 */
export function filterCandidatesByElo(
  fen: string,
  candidates: readonly EngineCandidateLine[],
  bot: BotProfile,
  rng: () => number = Math.random,
): EngineCandidateLine[] {
  if (candidates.length <= 1) return [...candidates];

  const before = new Chess(fen);
  const legalUcis = new Set<string>(
    before
      .moves({ verbose: true })
      .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
  );

  // Deduplicate and keep only legal moves sorted best-first.
  const deduped = new Map<string, EngineCandidateLine>();
  for (const c of candidates) {
    const uci = c.uci.trim().toLowerCase();
    if (!legalUcis.has(uci)) continue;
    const prev = deduped.get(uci);
    if (!prev || c.cp > prev.cp) {
      deduped.set(uci, { ...c, uci });
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => b.cp - a.cp);
  if (sorted.length <= 1) return sorted;

  const bestCp = sorted[0].cp;
  const isBlunderRoll = rng() < clamp(bot.style.blunderRate, 0, 0.5);
  const normalWindowCp = Math.max(25, Math.round(bot.style.targetAcpl * 1.9));
  const blunderWindowCp = Math.max(normalWindowCp, bot.style.maxBlunderCp);
  const allowedLossCp = isBlunderRoll ? blunderWindowCp : normalWindowCp;

  const eligible: EngineCandidateLine[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const cand = sorted[i];
    const cpLoss = Math.max(0, bestCp - cand.cp);

    if (cpLoss > allowedLossCp) continue;

    if (bot.estimatedElo > 1200) {
      // Never walk into a forced mate when the best move avoids it.
      if (bestCp > -5000 && cand.cp <= -5000) continue;

      // Strong players convert forced checkmates reliably.
      if (bestCp >= 9000 && bot.estimatedElo >= 1800 && cand.cp < 9000) continue;

      // Prevent cartoonish 1-ply hanging-piece drops above 1200 Elo.
      if (isObviousHangingPieceBlunder(before, cand.uci, cpLoss)) continue;
    }

    eligible.push(cand);
  }

  return eligible;
}

/**
 * Pure, deterministic heuristic scorer for a single candidate move under a
 * given bot's personality traits and centipawn-loss tolerance.
 */
export function scoreCandidateForBot(
  fen: string,
  candidate: EngineCandidateLine,
  bestCp: number,
  bot: BotProfile,
  opts?: {
    externalPriorProb?: number | null;
    lastMoveTo?: string | null;
    uniformPriorProb?: number | null;
  },
): CandidateScoreResult {
  const before = new Chess(fen);
  const mover = before.turn();
  const opponent: PieceColor = mover === 'w' ? 'b' : 'w';
  const enemyKingBefore = findKingSquare(before, opponent);
  const ringAttacksBefore = countKingRingAttacks(before, enemyKingBefore, mover);
  const materialBefore = computeNonKingMaterial(before);

  const after = new Chess(fen);
  const move = applyUciMove(after, candidate.uci);
  const cpLoss = Math.max(0, bestCp - candidate.cp);

  if (!move) {
    return {
      uci: candidate.uci,
      cp: candidate.cp,
      cpLoss,
      personalityBonus: -10,
      enginePenalty: -10,
      priorBonus: 0,
      totalScore: -20,
      features: {
        isCheck: false,
        isCheckmate: false,
        isCapture: false,
        isExchange: false,
        isQueenTrade: false,
        isRecapture: false,
        isCastling: false,
        isPromotion: false,
        isQuietCenterControl: false,
        isDevelopment: false,
        isPawnPush: false,
        isSacrificeLike: false,
        kingRingAttacks: 0,
        kingRingAttackDelta: 0,
        isEndgameSimplification: false,
        cpLoss,
      },
    };
  }

  const isCheck = after.isCheck();
  const isCheckmate = after.isCheckmate();
  const isCapture = Boolean(move.captured);
  const movedValue = PIECE_VALUES[move.piece];
  const capturedValue = move.captured ? PIECE_VALUES[move.captured] : 0;
  const isQueenTrade = move.piece === 'q' && move.captured === 'q';
  const isRecapture = Boolean(
    isCapture && opts?.lastMoveTo && move.to === opts.lastMoveTo,
  );
  const isCastling = move.flags.includes('k') || move.flags.includes('q');
  const isPromotion = Boolean(move.promotion);
  const oppDefendsTarget = after.isAttacked(move.to, opponent);

  const isExchange = Boolean(
    isCapture &&
      (Math.abs(movedValue - capturedValue) <= 1 ||
        (oppDefendsTarget && capturedValue >= movedValue - 1)),
  );

  const enemyKingAfter = findKingSquare(after, opponent);
  const kingRingAttacks = countKingRingAttacks(after, enemyKingAfter, mover);
  const kingRingAttackDelta = Math.max(0, kingRingAttacks - ringAttacksBefore);

  const homeRank = mover === 'w' ? '1' : '8';
  const isDevelopment =
    isCastling ||
    ((move.piece === 'n' || move.piece === 'b') &&
      move.from[1] === homeRank &&
      move.to[1] !== homeRank);

  const isPawnPush = move.piece === 'p' && !isCapture;
  const isWingEarlyPush =
    isPawnPush &&
    (move.from[0] === 'a' || move.from[0] === 'h') &&
    before.moveNumber() <= 10;

  const isQuietCenterControl =
    !isCapture &&
    !isCheck &&
    (CORE_CENTER_SQUARES.has(move.to) ||
      (EXTENDED_CENTER_SQUARES.has(move.to) && !oppDefendsTarget));

  const isSacrificeLike =
    movedValue >= 3 &&
    oppDefendsTarget &&
    capturedValue + 1 < movedValue &&
    cpLoss <= 45;

  const isEndgamePhase = materialBefore <= 28;
  const rankNumber = parseInt(move.to[1], 10);
  const isAdvancedPawnPush =
    move.piece === 'p' &&
    ((mover === 'w' && rankNumber >= 6) || (mover === 'b' && rankNumber <= 3));
  const isEndgameSimplification =
    (isEndgamePhase && (isExchange || move.piece === 'k' || isAdvancedPawnPush)) ||
    (isQueenTrade && cpLoss <= 30);

  const traits = bot.style.traits;
  let personalityBonus = 0;

  if (isCheckmate) {
    personalityBonus += 10;
  }

  // Aggression: checks, king-ring pressure, forward pawn storms, avoiding queen trades.
  if (isCheck) personalityBonus += 0.9 * traits.aggression;
  if (kingRingAttackDelta > 0) {
    personalityBonus += 0.38 * Math.min(3, kingRingAttackDelta) * traits.aggression;
  }
  if (kingRingAttacks >= 2) {
    personalityBonus += 0.18 * traits.aggression;
  }
  if (isPawnPush) {
    personalityBonus += 0.25 * traits.aggression;
  }
  if (isCapture && !isExchange) {
    personalityBonus += 0.2 * traits.aggression;
  }
  if (isQueenTrade) {
    personalityBonus -= 0.55 * traits.aggression;
  }

  // Tactical sharpness: sacrifices, forcing checks, promotions, captures.
  if (isSacrificeLike) personalityBonus += 0.95 * traits.tacticalSharpness;
  if (isCheck) personalityBonus += 0.45 * traits.tacticalSharpness;
  if (isPromotion) personalityBonus += 0.5 * traits.tacticalSharpness;
  if (isCapture) personalityBonus += 0.2 * traits.tacticalSharpness;

  // Exchange appetite: trades, queen trades, recaptures.
  if (isExchange) personalityBonus += 0.65 * traits.exchangeAppetite;
  if (isQueenTrade) personalityBonus += 0.6 * traits.exchangeAppetite;
  if (isRecapture) personalityBonus += 0.25 * traits.exchangeAppetite;

  // Positional control: castling, piece development, quiet central control.
  if (isCastling) personalityBonus += 0.55 * traits.positionalControl;
  if (isDevelopment) personalityBonus += 0.45 * traits.positionalControl;
  if (isQuietCenterControl) personalityBonus += 0.55 * traits.positionalControl;
  if (isWingEarlyPush) personalityBonus -= 0.25 * traits.positionalControl;

  // Endgame precision: simplification, king activity, passed/advanced pawns.
  if (isEndgameSimplification) personalityBonus += 0.75 * traits.endgamePrecision;
  if (isPromotion) personalityBonus += 0.4 * traits.endgamePrecision;

  // Contempt in balanced positions: resist drawish trades, keep tension alive.
  if (Math.abs(bestCp) <= 75) {
    if (isQueenTrade || isExchange) {
      personalityBonus -= 0.3 * traits.contempt;
    }
    if (isCheck || isPawnPush || kingRingAttackDelta > 0) {
      personalityBonus += 0.22 * traits.contempt;
    }
  }

  const engineScale = Math.max(25, bot.style.targetAcpl * 1.15);
  const enginePenalty = -(cpLoss / engineScale);

  let priorBonus = 0;
  if (
    typeof opts?.externalPriorProb === 'number' &&
    Number.isFinite(opts.externalPriorProb) &&
    opts.externalPriorProb > 0
  ) {
    const p = clamp(opts.externalPriorProb, 1e-4, 1);
    const uniform = clamp(opts.uniformPriorProb ?? 0.15, 1e-4, 1);
    priorBonus = 0.65 * Math.log(p / uniform);
  }

  const totalScore = enginePenalty + personalityBonus + priorBonus;

  return {
    uci: candidate.uci,
    cp: candidate.cp,
    cpLoss,
    personalityBonus,
    enginePenalty,
    priorBonus,
    totalScore,
    features: {
      isCheck,
      isCheckmate,
      isCapture,
      isExchange,
      isQueenTrade,
      isRecapture,
      isCastling,
      isPromotion,
      isQuietCenterControl,
      isDevelopment,
      isPawnPush,
      isSacrificeLike,
      kingRingAttacks,
      kingRingAttackDelta,
      isEndgameSimplification,
      cpLoss,
    },
  };
}

function sampleSoftmax(
  scored: readonly CandidateScoreResult[],
  temperature: number,
  rng: () => number,
): CandidateScoreResult {
  if (scored.length === 1) return scored[0];

  const temp = Math.max(0.08, temperature);
  let maxScore = -Infinity;
  for (const item of scored) {
    if (item.totalScore > maxScore) maxScore = item.totalScore;
  }

  const weights = scored.map((item) =>
    Math.exp((item.totalScore - maxScore) / temp),
  );
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    return scored[0];
  }

  const roll = clamp(rng(), 0, 0.999999) * totalWeight;
  let cumulative = 0;
  for (let i = 0; i < scored.length; i++) {
    cumulative += weights[i];
    if (roll < cumulative) {
      return scored[i];
    }
  }

  return scored[scored.length - 1];
}

/**
 * Computes a human-like thinking delay (ms) honoring book, recapture,
 * normal, and complex-position pacing with slight natural jitter.
 */
export function computeBotThinkDelayMs(
  bot: BotProfile,
  ctx: BotThinkDelayContext,
): number {
  const { timingMs } = bot.style;
  const rng = ctx.rng ?? Math.random;

  let baseMs: number;
  if (ctx.fromBook) {
    baseMs = timingMs.book;
  } else if (ctx.isRecapture) {
    baseMs = timingMs.recapture;
  } else if (ctx.candidateSpreadCp >= 120) {
    baseMs = timingMs.complex;
  } else if (ctx.candidateSpreadCp >= 50) {
    const ratio = (ctx.candidateSpreadCp - 50) / 70;
    baseMs = timingMs.normal + (timingMs.complex - timingMs.normal) * ratio * 0.55;
  } else {
    baseMs = timingMs.normal;
  }

  // +-10% jitter centered at 1.0 when rng() === 0.5.
  const jitterFactor = 0.9 + clamp(rng(), 0, 1) * 0.2;
  return Math.max(180, Math.round(baseMs * jitterFactor));
}

/**
 * Selects the next move for a personality bot:
 * 1. Opening book lookup (plies <= 12)
 * 2. MultiPV candidate evaluation via Stockfish (or injected evaluator)
 * 3. Elo-calibrated centipawn-loss window + hanging-piece guard
 * 4. Chess heuristic personality scoring + optional external neural prior
 * 5. Softmax sampling + human-like think delay calculation
 */
export async function selectBotPersonalityMove(
  fen: string,
  bot: BotProfile,
  opts: SelectBotMoveOptions = {},
): Promise<BotMoveSelection> {
  const rng = opts.rng ?? Math.random;
  const uciHistory = opts.uciHistory ?? [];
  const lastMoveTo = getLastMoveDestination(uciHistory);
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });

  if (legalMoves.length === 0) {
    throw new Error('Cannot select a bot move in a position with no legal moves.');
  }

  // Step 1: Opening book lookup for plies <= 12.
  const plyCount = inferPlyCount(fen, uciHistory);
  if (plyCount <= MAX_BOT_BOOK_PLIES) {
    const bookUci = lookupBotBookMove(bot.openingBookId, fen, uciHistory, rng);
    if (bookUci) {
      const bookCheck = new Chess(fen);
      const bookMove = applyUciMove(bookCheck, bookUci);
      if (bookMove) {
        const isRecap = Boolean(bookMove.captured && lastMoveTo === bookMove.to);
        return {
          uci: bookUci,
          san: bookMove.san,
          source: 'book',
          cp: null,
          cpLoss: 0,
          candidateSpreadCp: 0,
          isRecapture: isRecap,
          thinkDelayMs: computeBotThinkDelayMs(bot, {
            fromBook: true,
            isRecapture: isRecap,
            candidateSpreadCp: 0,
            rng,
          }),
          scoredCandidates: [],
        };
      }
    }
  }

  // Only one legal move: respond briskly without wasting MultiPV search.
  if (legalMoves.length === 1) {
    const only = legalMoves[0];
    const onlyUci = `${only.from}${only.to}${only.promotion ?? ''}`;
    const isRecap = Boolean(only.captured && lastMoveTo === only.to);
    return {
      uci: onlyUci,
      san: only.san,
      source: 'engine',
      cp: null,
      cpLoss: 0,
      candidateSpreadCp: 0,
      isRecapture: isRecap,
      thinkDelayMs: computeBotThinkDelayMs(bot, {
        fromBook: false,
        isRecapture: true,
        candidateSpreadCp: 0,
        rng,
      }),
      scoredCandidates: [],
    };
  }

  // Step 2: Fetch MultiPV candidates (clamped multiPV 4..10, depth 6..10).
  const multiPV = clamp(Math.round(bot.style.multiPV), 4, 10);
  const depth = clamp(Math.round(bot.style.searchDepth), 6, 10);
  const turn = getTurnFromFen(fen);

  let rawCandidates: EngineCandidateLine[] = [];
  if (opts.evaluateCandidates) {
    rawCandidates = await opts.evaluateCandidates(fen, depth, multiPV);
  } else {
    const analysis = await stockfishService.analyze({
      fen,
      depth,
      multiPV,
    });
    rawCandidates = engineLinesToCandidates(analysis.lines, turn);
    if (rawCandidates.length === 0 && analysis.bestMove) {
      rawCandidates = [{ uci: analysis.bestMove.toLowerCase(), cp: 0 }];
    }
  }

  // Step 3: Filter candidates through Elo cp-loss window & hanging-piece guard.
  const eligible = filterCandidatesByElo(fen, rawCandidates, bot, rng);

  if (eligible.length === 0) {
    const fallback = legalMoves[0];
    const fallbackUci = `${fallback.from}${fallback.to}${fallback.promotion ?? ''}`;
    const isRecap = Boolean(fallback.captured && lastMoveTo === fallback.to);
    return {
      uci: fallbackUci,
      san: fallback.san,
      source: 'fallback',
      cp: null,
      cpLoss: 0,
      candidateSpreadCp: 0,
      isRecapture: isRecap,
      thinkDelayMs: computeBotThinkDelayMs(bot, {
        fromBook: false,
        isRecapture: isRecap,
        candidateSpreadCp: 0,
        rng,
      }),
      scoredCandidates: [],
    };
  }

  const bestCp = eligible[0].cp;
  const candidateSpreadCp =
    eligible.length >= 2 ? Math.max(0, eligible[0].cp - eligible[1].cp) : 0;

  // Optional external neural prior (P3 Maia-2 ONNX hook).
  let priorMap: Record<string, number> | null = null;
  if (opts.externalPrior) {
    const legalUcis = legalMoves.map(
      (m) => `${m.from}${m.to}${m.promotion ?? ''}`,
    );
    try {
      priorMap = await opts.externalPrior(fen, legalUcis, bot.estimatedElo);
    } catch {
      priorMap = null;
    }
  }
  const uniformPriorProb = 1 / Math.max(1, legalMoves.length);

  // Step 4: Score every eligible candidate with chess.js heuristics + traits.
  const scoredCandidates = eligible.map((cand) =>
    scoreCandidateForBot(fen, cand, bestCp, bot, {
      externalPriorProb: priorMap ? (priorMap[cand.uci] ?? null) : null,
      uniformPriorProb,
      lastMoveTo,
    }),
  );

  // Step 5: Sample via softmax with bot's temperature.
  const chosen = sampleSoftmax(scoredCandidates, bot.style.softmaxTemp, rng);
  const chosenCheck = new Chess(fen);
  const chosenMove = applyUciMove(chosenCheck, chosen.uci);
  const isRecapture = Boolean(
    chosenMove?.captured && lastMoveTo === chosenMove.to,
  );

  return {
    uci: chosen.uci,
    san: chosenMove?.san ?? null,
    source: 'engine',
    cp: chosen.cp,
    cpLoss: chosen.cpLoss,
    candidateSpreadCp,
    isRecapture,
    thinkDelayMs: computeBotThinkDelayMs(bot, {
      fromBook: false,
      isRecapture,
      candidateSpreadCp,
      rng,
    }),
    scoredCandidates,
  };
}
