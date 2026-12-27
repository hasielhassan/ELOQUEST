/**
 * Client-first local chess OLAP analytics engine (replaces ClickHouse / Elasticsearch).
 *
 * Computes opening repertoire rollups, time-of-day performance buckets, game-phase
 * accuracy (opening / middlegame / endgame), per-piece accuracy & blunder counts
 * via `chess.js` replay, and real-play derived `PlayerSkills` radar scores entirely
 * in-browser with zero backend calls and zero PII.
 */

import { Chess, type Square } from 'chess.js';
import { OPENINGS_CATALOG } from '../../data/openings';
import { cpToWinPercent } from '../chess/MoveClassifier';
import { identifyOpeningFromMoves } from '../chess/OpeningsBook';
import type { StudyGameRecord } from '../cloud/LichessService';
import type {
  AnalyzedMoveRecord,
  GameRecord,
  MoveQuality,
  PieceColor,
  PlayerSkills,
  PromotionPiece,
} from '../storage/types';

export type TimeOfDayBucket = 'morning' | 'afternoon' | 'evening' | 'night';
export type GamePhaseKey = 'opening' | 'middlegame' | 'endgame';
export type PieceTypeKey = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export interface OpeningInsightRow {
  eco: string;
  name: string;
  nameEs: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Win percentage (0..100, 1 decimal place). */
  winRatePct: number;
  /** Chess score percentage: (wins + 0.5 * draws) / decidedOrTotal * 100. */
  scorePct: number;
  avgAccuracy: number | null;
}

export interface TimeOfDayStat {
  bucket: TimeOfDayBucket;
  hourRange: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRatePct: number;
  scorePct: number;
  avgAccuracy: number | null;
}

export interface PhaseAccuracyStat {
  phase: GamePhaseKey;
  moves: number;
  avgAccuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
}

export interface PieceAccuracyStat {
  piece: PieceTypeKey;
  moves: number;
  avgAccuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  brilliants: number;
  bestOrGreat: number;
}

export interface PlayerInsightsSummary {
  totalGames: number;
  totalStudyGames: number;
  analyzedGames: number;
  analyzedMoves: number;
  overallWinRatePct: number;
  overallScorePct: number;
  overallAvgAccuracy: number | null;
  totalBlunders: number;
  totalMistakes: number;
  totalInaccuracies: number;
  openingBreakdown: OpeningInsightRow[];
  timeOfDayBreakdown: TimeOfDayStat[];
  bestTimeOfDay: TimeOfDayBucket | null;
  phaseAccuracy: Record<GamePhaseKey, PhaseAccuracyStat>;
  pieceAccuracy: Record<PieceTypeKey, PieceAccuracyStat>;
  derivedSkills: PlayerSkills;
}

export interface ComputeInsightsOptions {
  /** Optional username to orient StudyGameRecord W/D/L when importing a player's own games. */
  playerUsername?: string;
}

const PIECE_KEYS: readonly PieceTypeKey[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const PHASE_KEYS: readonly GamePhaseKey[] = ['opening', 'middlegame', 'endgame'];
const TIME_OF_DAY_META: ReadonlyArray<{ bucket: TimeOfDayBucket; hourRange: string }> = [
  { bucket: 'morning', hourRange: '06-11' },
  { bucket: 'afternoon', hourRange: '12-17' },
  { bucket: 'evening', hourRange: '18-22' },
  { bucket: 'night', hourRange: '23-05' },
];

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;
const FEN_HEADER_RE = /\[FEN\s+"([^"]+)"\]/;

const NON_PAWN_MATERIAL_WEIGHTS: Record<string, number> = {
  q: 9,
  Q: 9,
  r: 5,
  R: 5,
  b: 3,
  B: 3,
  n: 3,
  N: 3,
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function pct1(part: number, total: number): number {
  if (total <= 0) return 0;
  return round1((part / total) * 100);
}

/**
 * Classifies an epoch-ms timestamp into local time-of-day buckets:
 * - `morning`: 06:00–11:59
 * - `afternoon`: 12:00–17:59
 * - `evening`: 18:00–22:59
 * - `night`: 23:00–05:59
 */
export function getTimeOfDayBucket(playedAtMs: number): TimeOfDayBucket {
  const hour = new Date(playedAtMs).getHours();
  if (hour >= 6 && hour <= 11) return 'morning';
  if (hour >= 12 && hour <= 17) return 'afternoon';
  if (hour >= 18 && hour <= 22) return 'evening';
  return 'night';
}

/**
 * Sums total non-pawn, non-king material across both sides from a FEN string
 * (Q=9, R=5, B=3, N=3; full starting board = 62).
 */
export function computeNonPawnMaterial(fen: string): number {
  const placement = fen.trim().split(/\s+/)[0] ?? '';
  let total = 0;
  for (let i = 0; i < placement.length; i++) {
    const weight = NON_PAWN_MATERIAL_WEIGHTS[placement[i]];
    if (weight) total += weight;
  }
  return total;
}

/**
 * Classifies a 1-indexed ply into `'opening'` (1–20), `'middlegame'` (21–60),
 * or `'endgame'` (61+ or low remaining material <= 20 non-pawn points).
 */
export function classifyGamePhase(ply: number, fen?: string): GamePhaseKey {
  if (ply >= 61) return 'endgame';
  if (fen && computeNonPawnMaterial(fen) <= 20) return 'endgame';
  if (ply <= 20) return 'opening';
  return 'middlegame';
}

function inferPieceFromSan(san: string): PieceTypeKey {
  const trimmed = san.trim();
  if (!trimmed) return 'p';
  if (trimmed.startsWith('O-O') || trimmed.startsWith('0-0')) return 'k';
  const ch = trimmed[0];
  if (ch === 'N') return 'n';
  if (ch === 'B') return 'b';
  if (ch === 'R') return 'r';
  if (ch === 'Q') return 'q';
  if (ch === 'K') return 'k';
  return 'p';
}

function applySanOrUci(chess: Chess, san?: string, uci?: string): PieceTypeKey | null {
  if (san) {
    try {
      const moved = chess.move(san.trim());
      if (moved) return moved.piece as PieceTypeKey;
    } catch {
      // Fall through to UCI attempt
    }
  }

  if (uci && UCI_RE.test(uci.trim())) {
    const clean = uci.trim().toLowerCase();
    const from = clean.slice(0, 2) as Square;
    const to = clean.slice(2, 4) as Square;
    const promotion = clean.length === 5 ? (clean[4] as PromotionPiece) : undefined;
    try {
      const moved = chess.move({ from, to, promotion });
      if (moved) return moved.piece as PieceTypeKey;
    } catch {
      // Fall through
    }
  }

  return null;
}

function extractInitialFenFromPgn(pgn?: string): string | null {
  if (!pgn) return null;
  const match = FEN_HEADER_RE.exec(pgn);
  return match?.[1]?.trim() || null;
}

function extractMovesFromGameRecord(game: GameRecord): string[] {
  if (game.moveAnalyses && game.moveAnalyses.length > 0) {
    return game.moveAnalyses.map((m) => m.san || m.uci).filter(Boolean);
  }
  if (game.pgn && game.pgn.trim()) {
    try {
      const chess = new Chess();
      chess.loadPgn(game.pgn);
      return chess.history();
    } catch {
      return [];
    }
  }
  return [];
}

function extractMovesFromStudyGame(study: StudyGameRecord): string[] {
  if (Array.isArray(study.movesSan) && study.movesSan.length > 0) {
    return study.movesSan;
  }
  if (study.pgn && study.pgn.trim()) {
    try {
      const chess = new Chess();
      chess.loadPgn(study.pgn);
      return chess.history();
    } catch {
      return [];
    }
  }
  return [];
}

function findSpanishNameForEco(eco: string, englishName: string): string {
  const exact = OPENINGS_CATALOG.find(
    (entry) => entry.eco === eco && entry.name.toLowerCase() === englishName.toLowerCase(),
  );
  if (exact) return exact.nameEs;
  const byEco = OPENINGS_CATALOG.find((entry) => entry.eco === eco);
  return byEco?.nameEs ?? englishName;
}

function estimateFallbackMoveMetrics(
  moverColor: PieceColor,
  prevEvalWhiteCp: number,
  currEvalWhiteCp: number,
): { accuracy: number; quality: MoveQuality } {
  const winBeforeWhite = cpToWinPercent(prevEvalWhiteCp);
  const winAfterWhite = cpToWinPercent(currEvalWhiteCp);
  const winBeforeMover = moverColor === 'w' ? winBeforeWhite : 100 - winBeforeWhite;
  const winAfterMover = moverColor === 'w' ? winAfterWhite : 100 - winAfterWhite;
  const winLoss = Math.max(0, winBeforeMover - winAfterMover);

  const accuracy = Math.max(
    0,
    Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669),
  );

  let quality: MoveQuality = 'good';
  if (winLoss <= 2.5) quality = 'best';
  else if (winLoss <= 7.5) quality = 'good';
  else if (winLoss <= 15) quality = 'inaccuracy';
  else if (winLoss <= 26) quality = 'mistake';
  else quality = 'blunder';

  return { accuracy: round1(accuracy), quality };
}

interface MutableOpeningBucket {
  eco: string;
  name: string;
  nameEs: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  accuracySum: number;
  accuracyCount: number;
}

interface MutableTimeBucket {
  bucket: TimeOfDayBucket;
  hourRange: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  accuracySum: number;
  accuracyCount: number;
}

interface MutablePhaseBucket {
  phase: GamePhaseKey;
  moves: number;
  accuracySum: number;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
}

interface MutablePieceBucket {
  piece: PieceTypeKey;
  moves: number;
  accuracySum: number;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  brilliants: number;
  bestOrGreat: number;
}

function resolveStudyOutcome(
  study: StudyGameRecord,
  playerUsername?: string,
): 'win' | 'loss' | 'draw' | null {
  if (study.result === '1/2-1/2') return 'draw';
  if (study.result !== '1-0' && study.result !== '0-1') return null;

  const lowerUser = playerUsername?.trim().toLowerCase();
  const isPlayerBlack =
    Boolean(lowerUser) && study.black.trim().toLowerCase() === lowerUser;

  if (study.result === '1-0') {
    return isPlayerBlack ? 'loss' : 'win';
  }
  return isPlayerBlack ? 'win' : 'loss';
}

function resolveOpeningForGame(game: GameRecord): {
  eco: string;
  name: string;
  nameEs: string;
} | null {
  // Custom-FEN variants (e.g. Chess960) do not map to standard ECO openings
  const customStart = extractInitialFenFromPgn(game.pgn);
  if (
    customStart &&
    !customStart.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')
  ) {
    return null;
  }

  const moves = extractMovesFromGameRecord(game);
  if (moves.length === 0) return null;

  const fens =
    game.moveAnalyses && game.moveAnalyses.length > 0
      ? game.moveAnalyses.map((m) => m.fenAfter).filter(Boolean)
      : undefined;

  const matched = identifyOpeningFromMoves(
    moves,
    fens && fens.length === moves.length ? fens : undefined,
  );
  if (matched) {
    return { eco: matched.eco, name: matched.name, nameEs: matched.nameEs };
  }
  return {
    eco: 'A00',
    name: 'Unclassified Opening',
    nameEs: 'Apertura sin clasificar',
  };
}

function resolveOpeningForStudy(study: StudyGameRecord): {
  eco: string;
  name: string;
  nameEs: string;
} | null {
  const ecoTrimmed = study.eco?.trim();
  const nameTrimmed = study.openingName?.trim();

  if (ecoTrimmed) {
    const moves = !nameTrimmed ? extractMovesFromStudyGame(study) : [];
    const matched = moves.length > 0 ? identifyOpeningFromMoves(moves) : null;
    const resolvedName = nameTrimmed || matched?.name || ecoTrimmed;
    const resolvedNameEs =
      matched?.nameEs || findSpanishNameForEco(ecoTrimmed, resolvedName);
    return {
      eco: ecoTrimmed,
      name: resolvedName,
      nameEs: resolvedNameEs,
    };
  }

  const moves = extractMovesFromStudyGame(study);
  if (moves.length === 0) return null;
  const matched = identifyOpeningFromMoves(moves);
  if (matched) {
    return { eco: matched.eco, name: matched.name, nameEs: matched.nameEs };
  }

  if (nameTrimmed) {
    return {
      eco: 'A00',
      name: nameTrimmed,
      nameEs: nameTrimmed,
    };
  }

  return null;
}

/**
 * Computes full local chess OLAP insights across archived games and optional
 * imported study games. Pure, deterministic, offline-first.
 */
export function computeLocalInsights(
  games: readonly GameRecord[],
  importedStudyGames?: readonly StudyGameRecord[],
  options?: ComputeInsightsOptions,
): PlayerInsightsSummary {
  const openingMap = new Map<string, MutableOpeningBucket>();
  const timeBuckets = new Map<TimeOfDayBucket, MutableTimeBucket>();
  for (const meta of TIME_OF_DAY_META) {
    timeBuckets.set(meta.bucket, {
      bucket: meta.bucket,
      hourRange: meta.hourRange,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      accuracySum: 0,
      accuracyCount: 0,
    });
  }

  const phaseBuckets: Record<GamePhaseKey, MutablePhaseBucket> = {
    opening: { phase: 'opening', moves: 0, accuracySum: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    middlegame: {
      phase: 'middlegame',
      moves: 0,
      accuracySum: 0,
      blunders: 0,
      mistakes: 0,
      inaccuracies: 0,
    },
    endgame: { phase: 'endgame', moves: 0, accuracySum: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
  };

  const pieceBuckets = {} as Record<PieceTypeKey, MutablePieceBucket>;
  for (const piece of PIECE_KEYS) {
    pieceBuckets[piece] = {
      piece,
      moves: 0,
      accuracySum: 0,
      blunders: 0,
      mistakes: 0,
      inaccuracies: 0,
      brilliants: 0,
      bestOrGreat: 0,
    };
  }

  let totalWins = 0;
  let totalDraws = 0;
  let gameAccuracySum = 0;
  let gameAccuracyCount = 0;

  let analyzedGames = 0;
  let analyzedMoves = 0;
  let totalMoveAccuracySum = 0;
  let totalBlunders = 0;
  let totalMistakes = 0;
  let totalInaccuracies = 0;
  let totalMisses = 0;
  let totalBrilliants = 0;
  let totalBestOrGreat = 0;

  let endgameGamesReached = 0;
  let endgameGamesScoreSum = 0;

  const upsertOpening = (
    info: { eco: string; name: string; nameEs: string },
    outcome: 'win' | 'loss' | 'draw' | null,
    accuracy?: number,
  ) => {
    const key = `${info.eco}::${info.name}`;
    let row = openingMap.get(key);
    if (!row) {
      row = {
        eco: info.eco,
        name: info.name,
        nameEs: info.nameEs,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        accuracySum: 0,
        accuracyCount: 0,
      };
      openingMap.set(key, row);
    }
    row.games += 1;
    if (outcome === 'win') row.wins += 1;
    else if (outcome === 'draw') row.draws += 1;
    else if (outcome === 'loss') row.losses += 1;

    if (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0) {
      row.accuracySum += accuracy;
      row.accuracyCount += 1;
    }
  };

  for (const game of games) {
    if (game.result === 'win') totalWins += 1;
    else if (game.result === 'draw') totalDraws += 1;

    if (typeof game.accuracy === 'number' && Number.isFinite(game.accuracy) && game.accuracy > 0) {
      gameAccuracySum += game.accuracy;
      gameAccuracyCount += 1;
    }

    // 1. Opening breakdown
    const openingInfo = resolveOpeningForGame(game);
    if (openingInfo) {
      upsertOpening(openingInfo, game.result, game.accuracy);
    }

    // 2. Time-of-day breakdown
    if (typeof game.playedAt === 'number' && Number.isFinite(game.playedAt)) {
      const todKey = getTimeOfDayBucket(game.playedAt);
      const bucket = timeBuckets.get(todKey);
      if (bucket) {
        bucket.games += 1;
        if (game.result === 'win') bucket.wins += 1;
        else if (game.result === 'draw') bucket.draws += 1;
        else bucket.losses += 1;
        if (typeof game.accuracy === 'number' && Number.isFinite(game.accuracy) && game.accuracy > 0) {
          bucket.accuracySum += game.accuracy;
          bucket.accuracyCount += 1;
        }
      }
    }

    // Track whether the game reached an endgame for endgame conversion signal
    const reachedEndgame =
      game.movesCount >= 61 ||
      (Boolean(game.finalFen) && computeNonPawnMaterial(game.finalFen) <= 20);
    if (reachedEndgame) {
      endgameGamesReached += 1;
      endgameGamesScoreSum += game.result === 'win' ? 1 : game.result === 'draw' ? 0.5 : 0;
    }

    // 3 & 4. Game-phase accuracy and per-piece accuracy via chess.js replay
    const analyses: readonly AnalyzedMoveRecord[] | undefined = game.moveAnalyses;
    if (!analyses || analyses.length === 0) continue;

    analyzedGames += 1;
    const chess = new Chess();
    const initialFen = extractInitialFenFromPgn(game.pgn);
    if (initialFen) {
      try {
        chess.load(initialFen);
      } catch {
        // Keep standard starting position
      }
    }

    let prevEvalWhiteCp = 25;

    for (let i = 0; i < analyses.length; i++) {
      const rec = analyses[i];
      const ply = typeof rec.ply === 'number' && rec.ply > 0 ? rec.ply : i + 1;
      const moverColor: PieceColor = ply % 2 === 1 ? 'w' : 'b';
      const fenBefore = chess.fen();

      let piece = applySanOrUci(chess, rec.san, rec.uci);
      if (!piece) {
        piece = inferPieceFromSan(rec.san);
        if (rec.fenAfter) {
          try {
            chess.load(rec.fenAfter);
          } catch {
            // Keep current board state if fenAfter cannot be loaded
          }
        }
      }

      const currEvalWhiteCp =
        typeof rec.evalWhiteCp === 'number' && Number.isFinite(rec.evalWhiteCp)
          ? rec.evalWhiteCp
          : prevEvalWhiteCp;

      if (moverColor === game.playerColor) {
        const phase = classifyGamePhase(ply, fenBefore || rec.fenAfter);
        const metrics = rec.classification
          ? {
              accuracy: rec.classification.accuracy,
              quality: rec.classification.quality,
            }
          : estimateFallbackMoveMetrics(moverColor, prevEvalWhiteCp, currEvalWhiteCp);

        const moveAccuracy = Math.max(0, Math.min(100, metrics.accuracy));
        const quality = metrics.quality;

        analyzedMoves += 1;
        totalMoveAccuracySum += moveAccuracy;

        const phaseBucket = phaseBuckets[phase];
        phaseBucket.moves += 1;
        phaseBucket.accuracySum += moveAccuracy;

        const pieceBucket = pieceBuckets[piece];
        pieceBucket.moves += 1;
        pieceBucket.accuracySum += moveAccuracy;

        if (quality === 'blunder') {
          totalBlunders += 1;
          phaseBucket.blunders += 1;
          pieceBucket.blunders += 1;
        } else if (quality === 'mistake') {
          totalMistakes += 1;
          phaseBucket.mistakes += 1;
          pieceBucket.mistakes += 1;
        } else if (quality === 'inaccuracy') {
          totalInaccuracies += 1;
          phaseBucket.inaccuracies += 1;
          pieceBucket.inaccuracies += 1;
        } else if (quality === 'miss') {
          totalMisses += 1;
        } else if (quality === 'brilliant') {
          totalBrilliants += 1;
          pieceBucket.brilliants += 1;
          totalBestOrGreat += 1;
          pieceBucket.bestOrGreat += 1;
        } else if (quality === 'great' || quality === 'best') {
          totalBestOrGreat += 1;
          pieceBucket.bestOrGreat += 1;
        }
      }

      prevEvalWhiteCp = currEvalWhiteCp;
    }
  }

  // Fold optional imported study games into the opening breakdown
  const studyList = importedStudyGames ?? [];
  for (const study of studyList) {
    const openingInfo = resolveOpeningForStudy(study);
    if (!openingInfo) continue;
    const outcome = resolveStudyOutcome(study, options?.playerUsername);
    upsertOpening(openingInfo, outcome);
  }

  // Finalize Opening Breakdown
  const openingBreakdown: OpeningInsightRow[] = Array.from(openingMap.values())
    .map((row) => {
      const decided = row.wins + row.draws + row.losses;
      const denom = decided > 0 ? decided : row.games;
      return {
        eco: row.eco,
        name: row.name,
        nameEs: row.nameEs,
        games: row.games,
        wins: row.wins,
        draws: row.draws,
        losses: row.losses,
        winRatePct: pct1(row.wins, denom),
        scorePct: pct1(row.wins + 0.5 * row.draws, denom),
        avgAccuracy: row.accuracyCount > 0 ? round1(row.accuracySum / row.accuracyCount) : null,
      };
    })
    .sort((a, b) => {
      if (b.games !== a.games) return b.games - a.games;
      if (b.winRatePct !== a.winRatePct) return b.winRatePct - a.winRatePct;
      return a.eco.localeCompare(b.eco);
    });

  // Finalize Time-of-day Breakdown
  const timeOfDayBreakdown: TimeOfDayStat[] = TIME_OF_DAY_META.map((meta) => {
    const b = timeBuckets.get(meta.bucket)!;
    return {
      bucket: b.bucket,
      hourRange: b.hourRange,
      games: b.games,
      wins: b.wins,
      draws: b.draws,
      losses: b.losses,
      winRatePct: pct1(b.wins, b.games),
      scorePct: pct1(b.wins + 0.5 * b.draws, b.games),
      avgAccuracy: b.accuracyCount > 0 ? round1(b.accuracySum / b.accuracyCount) : null,
    };
  });

  let bestTimeOfDay: TimeOfDayBucket | null = null;
  let bestTodScore = -1;
  let bestTodGames = 0;
  for (const row of timeOfDayBreakdown) {
    if (row.games === 0) continue;
    if (
      row.scorePct > bestTodScore ||
      (row.scorePct === bestTodScore && row.games > bestTodGames)
    ) {
      bestTodScore = row.scorePct;
      bestTodGames = row.games;
      bestTimeOfDay = row.bucket;
    }
  }

  // Finalize Phase Accuracy
  const phaseAccuracy = {} as Record<GamePhaseKey, PhaseAccuracyStat>;
  for (const phase of PHASE_KEYS) {
    const b = phaseBuckets[phase];
    phaseAccuracy[phase] = {
      phase,
      moves: b.moves,
      avgAccuracy: b.moves > 0 ? round1(b.accuracySum / b.moves) : null,
      blunders: b.blunders,
      mistakes: b.mistakes,
      inaccuracies: b.inaccuracies,
    };
  }

  // Finalize Piece Accuracy
  const pieceAccuracy = {} as Record<PieceTypeKey, PieceAccuracyStat>;
  for (const piece of PIECE_KEYS) {
    const b = pieceBuckets[piece];
    pieceAccuracy[piece] = {
      piece,
      moves: b.moves,
      avgAccuracy: b.moves > 0 ? round1(b.accuracySum / b.moves) : null,
      blunders: b.blunders,
      mistakes: b.mistakes,
      inaccuracies: b.inaccuracies,
      brilliants: b.brilliants,
      bestOrGreat: b.bestOrGreat,
    };
  }

  const totalGames = games.length;
  const overallWinRatePct = pct1(totalWins, totalGames);
  const overallScorePct = pct1(totalWins + 0.5 * totalDraws, totalGames);
  const overallAvgAccuracy =
    analyzedMoves > 0
      ? round1(totalMoveAccuracySum / analyzedMoves)
      : gameAccuracyCount > 0
        ? round1(gameAccuracySum / gameAccuracyCount)
        : null;

  // 5. Derive Skill Radar Scores (0..100) reflecting real game play
  const derivedSkills = deriveSkillRadar({
    totalGames,
    overallScorePct,
    overallAvgAccuracy,
    analyzedMoves,
    totalBlunders,
    totalMistakes,
    totalMisses,
    totalBrilliants,
    totalBestOrGreat,
    endgameGamesReached,
    endgameConversionPct:
      endgameGamesReached > 0 ? (endgameGamesScoreSum / endgameGamesReached) * 100 : null,
    phaseAccuracy,
    pieceAccuracy,
  });

  return {
    totalGames,
    totalStudyGames: studyList.length,
    analyzedGames,
    analyzedMoves,
    overallWinRatePct,
    overallScorePct,
    overallAvgAccuracy,
    totalBlunders,
    totalMistakes,
    totalInaccuracies,
    openingBreakdown,
    timeOfDayBreakdown,
    bestTimeOfDay,
    phaseAccuracy,
    pieceAccuracy,
    derivedSkills,
  };
}

interface RadarInputs {
  totalGames: number;
  overallScorePct: number;
  overallAvgAccuracy: number | null;
  analyzedMoves: number;
  totalBlunders: number;
  totalMistakes: number;
  totalMisses: number;
  totalBrilliants: number;
  totalBestOrGreat: number;
  endgameGamesReached: number;
  endgameConversionPct: number | null;
  phaseAccuracy: Record<GamePhaseKey, PhaseAccuracyStat>;
  pieceAccuracy: Record<PieceTypeKey, PieceAccuracyStat>;
}

function deriveSkillRadar(input: RadarInputs): PlayerSkills {
  const {
    totalGames,
    overallScorePct,
    overallAvgAccuracy,
    analyzedMoves,
    totalBlunders,
    totalMistakes,
    totalMisses,
    totalBrilliants,
    totalBestOrGreat,
    endgameConversionPct,
    phaseAccuracy,
    pieceAccuracy,
  } = input;

  if (totalGames === 0 && analyzedMoves === 0) {
    return {
      openings: 50,
      endgames: 50,
      tactics: 50,
      vision: 50,
      precision: 50,
    };
  }

  const basePrecision =
    overallAvgAccuracy !== null
      ? overallAvgAccuracy
      : 45 + overallScorePct * 0.45;

  // Openings axis: anchored in real opening-phase accuracy (plies 1-20)
  const openingPhaseAcc = phaseAccuracy.opening.avgAccuracy;
  const openingsRaw =
    openingPhaseAcc !== null
      ? totalGames > 0
        ? openingPhaseAcc * 0.85 + overallScorePct * 0.15
        : openingPhaseAcc
      : basePrecision * 0.75 + overallScorePct * 0.25;

  // Endgames axis: anchored in real endgame-phase accuracy (plies 61+ or low material)
  const endgamePhaseAcc = phaseAccuracy.endgame.avgAccuracy;
  const endgamesRaw =
    endgamePhaseAcc !== null
      ? endgameConversionPct !== null
        ? endgamePhaseAcc * 0.82 + endgameConversionPct * 0.18
        : endgamePhaseAcc
      : endgameConversionPct !== null
        ? basePrecision * 0.65 + endgameConversionPct * 0.35
        : basePrecision * 0.85 + overallScorePct * 0.15;

  // Tactics axis: middlegame accuracy + sharp best/brilliant rate - tactical blunders/misses
  let tacticsRaw = basePrecision;
  if (analyzedMoves > 0) {
    const midBase = phaseAccuracy.middlegame.avgAccuracy ?? basePrecision;
    const sharpBonus = Math.min(
      12,
      ((totalBrilliants * 3 + totalBestOrGreat) / analyzedMoves) * 14,
    );
    const tacticalPenalty = Math.min(
      35,
      ((totalBlunders * 1.4 + totalMisses * 1.1) / analyzedMoves) * 120,
    );
    tacticsRaw = midBase + sharpBonus - tacticalPenalty;
  }

  // Vision axis: blunder avoidance across board & tactical pieces (n, b, q)
  let visionRaw = basePrecision;
  if (analyzedMoves > 0) {
    const blunderRate = (totalBlunders + totalMisses) / analyzedMoves;
    const mistakeRate = totalMistakes / analyzedMoves;
    const tacticalPieceMoves =
      pieceAccuracy.n.moves + pieceAccuracy.b.moves + pieceAccuracy.q.moves;
    const tacticalPieceBlunders =
      pieceAccuracy.n.blunders + pieceAccuracy.b.blunders + pieceAccuracy.q.blunders;
    const pieceSafety =
      tacticalPieceMoves > 0
        ? Math.max(0, 100 - (tacticalPieceBlunders / tacticalPieceMoves) * 280)
        : 100;
    const globalSafety = Math.max(0, 100 - blunderRate * 260 - mistakeRate * 85);
    visionRaw = basePrecision * 0.45 + globalSafety * 0.35 + pieceSafety * 0.2;
  }

  return {
    openings: clampScore(openingsRaw),
    endgames: clampScore(endgamesRaw),
    tactics: clampScore(tacticsRaw),
    vision: clampScore(visionRaw),
    precision: clampScore(basePrecision),
  };
}
