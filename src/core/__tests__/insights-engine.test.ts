import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  classifyGamePhase,
  computeLocalInsights,
  computeNonPawnMaterial,
  getTimeOfDayBucket,
} from '../analytics/InsightsEngine';
import type { StudyGameRecord } from '../cloud/LichessService';
import type {
  AnalyzedMoveRecord,
  GameRecord,
  MoveQuality,
  PieceColor,
} from '../storage/types';

function makeClassification(quality: MoveQuality, accuracy: number) {
  return {
    quality,
    symbol: quality === 'blunder' ? '??' : quality === 'brilliant' ? '!!' : '',
    color: '#4e8069',
    accuracy,
    cpLoss: Math.max(0, Math.round((100 - accuracy) * 3)),
    winPctLoss: Math.max(0, Math.round((100 - accuracy) * 0.4)),
  };
}

function buildAnalyzedMoves(
  sanMoves: readonly string[],
  perPlySpec: Record<number, { quality: MoveQuality; accuracy: number }> = {},
  defaultAccuracy = 88,
): { moveAnalyses: AnalyzedMoveRecord[]; pgn: string; finalFen: string } {
  const chess = new Chess();
  const moveAnalyses: AnalyzedMoveRecord[] = [];

  for (let i = 0; i < sanMoves.length; i++) {
    const moved = chess.move(sanMoves[i]);
    if (!moved) {
      throw new Error(`Illegal test move "${sanMoves[i]}" at ply ${i + 1}`);
    }
    const ply = i + 1;
    const spec = perPlySpec[ply] ?? { quality: 'best' as MoveQuality, accuracy: defaultAccuracy };
    moveAnalyses.push({
      ply,
      san: moved.san,
      uci: `${moved.from}${moved.to}${moved.promotion ?? ''}`,
      fenAfter: chess.fen(),
      evalWhiteCp: 30,
      scoreDisplay: '+0.3',
      classification: makeClassification(spec.quality, spec.accuracy),
    });
  }

  return {
    moveAnalyses,
    pgn: chess.pgn(),
    finalFen: chess.fen(),
  };
}

function makeGame(overrides: Partial<GameRecord> & { id: string }): GameRecord {
  return {
    playedAt: new Date(2026, 4, 10, 9, 30, 0).getTime(),
    mode: 'stockfish',
    playerColor: 'w' as PieceColor,
    opponentName: 'Test Bot',
    opponentElo: 1400,
    timeControlLabel: '10+0',
    result: 'win',
    termination: 'checkmate',
    accuracy: 85,
    eloDelta: 12,
    pgn: '',
    finalFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    movesCount: 20,
    ...overrides,
  };
}

describe('InsightsEngine local OLAP analytics', () => {
  it('returns clean neutral defaults for empty game history', () => {
    const summary = computeLocalInsights([]);
    expect(summary.totalGames).toBe(0);
    expect(summary.analyzedMoves).toBe(0);
    expect(summary.openingBreakdown).toEqual([]);
    expect(summary.bestTimeOfDay).toBeNull();
    expect(summary.timeOfDayBreakdown).toHaveLength(4);
    expect(summary.derivedSkills).toEqual({
      openings: 50,
      endgames: 50,
      tactics: 50,
      vision: 50,
      precision: 50,
    });
  });

  it('aggregates opening W/D/L rollups from local games and imported study games (with and without ECO)', () => {
    const sicilianA = buildAnalyzedMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4']);
    const sicilianB = buildAnalyzedMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4']);
    const french = buildAnalyzedMoves(['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4']);

    const games: GameRecord[] = [
      makeGame({ id: 'g1', result: 'win', accuracy: 91, ...sicilianA }),
      makeGame({ id: 'g2', result: 'loss', accuracy: 71, ...sicilianB }),
      makeGame({ id: 'g3', result: 'draw', accuracy: 82, ...french }),
    ];

    const studyGames: StudyGameRecord[] = [
      {
        id: 's1',
        source: 'lichess-user',
        white: 'Hero',
        black: 'Rival',
        result: '1-0',
        date: '2026.05.01',
        event: 'Rated Rapid',
        // Missing eco intentionally — must be identified via identifyOpeningFromMoves!
        pgn: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4',
        movesSan: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'],
      },
      {
        id: 's2',
        source: 'classic',
        white: 'Capablanca',
        black: 'Marshall',
        result: '1-0',
        date: '1918.10.23',
        event: 'New York',
        eco: 'C89',
        openingName: 'Ruy Lopez: Marshall Attack',
        pgn: '1. e4 e5',
        movesSan: ['e4', 'e5'],
      },
    ];

    const summary = computeLocalInsights(games, studyGames);
    expect(summary.totalGames).toBe(3);
    expect(summary.totalStudyGames).toBe(2);

    const sicilianRow = summary.openingBreakdown.find((o) => o.eco === 'B54');
    expect(sicilianRow).toBeDefined();
    expect(sicilianRow?.games).toBe(3); // 2 local + 1 study without eco
    expect(sicilianRow?.wins).toBe(2);
    expect(sicilianRow?.losses).toBe(1);
    expect(sicilianRow?.draws).toBe(0);
    expect(sicilianRow?.winRatePct).toBe(66.7);

    const frenchRow = summary.openingBreakdown.find((o) => o.eco === 'C15');
    expect(frenchRow).toBeDefined();
    expect(frenchRow?.games).toBe(1);
    expect(frenchRow?.draws).toBe(1);
    expect(frenchRow?.winRatePct).toBe(0);
    expect(frenchRow?.scorePct).toBe(50);

    const marshallRow = summary.openingBreakdown.find((o) => o.eco === 'C89');
    expect(marshallRow).toBeDefined();
    expect(marshallRow?.games).toBe(1);
    expect(marshallRow?.wins).toBe(1);
    expect(marshallRow?.winRatePct).toBe(100);
  });

  it('buckets games accurately into morning (6-11), afternoon (12-17), evening (18-22), and night (23-5)', () => {
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 6, 0).getTime())).toBe('morning');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 11, 59).getTime())).toBe('morning');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 12, 0).getTime())).toBe('afternoon');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 17, 59).getTime())).toBe('afternoon');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 18, 0).getTime())).toBe('evening');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 22, 59).getTime())).toBe('evening');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 23, 0).getTime())).toBe('night');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 2, 15).getTime())).toBe('night');
    expect(getTimeOfDayBucket(new Date(2026, 4, 1, 5, 59).getTime())).toBe('night');

    const games: GameRecord[] = [
      makeGame({ id: 'm1', playedAt: new Date(2026, 4, 1, 8, 0).getTime(), result: 'win' }),
      makeGame({ id: 'm2', playedAt: new Date(2026, 4, 2, 10, 0).getTime(), result: 'win' }),
      makeGame({ id: 'a1', playedAt: new Date(2026, 4, 1, 14, 0).getTime(), result: 'win' }),
      makeGame({ id: 'a2', playedAt: new Date(2026, 4, 2, 16, 0).getTime(), result: 'loss' }),
      makeGame({ id: 'e1', playedAt: new Date(2026, 4, 1, 20, 0).getTime(), result: 'draw' }),
      makeGame({ id: 'n1', playedAt: new Date(2026, 4, 1, 23, 30).getTime(), result: 'loss' }),
      makeGame({ id: 'n2', playedAt: new Date(2026, 4, 2, 3, 0).getTime(), result: 'loss' }),
    ];

    const summary = computeLocalInsights(games);
    const byBucket = Object.fromEntries(
      summary.timeOfDayBreakdown.map((row) => [row.bucket, row]),
    );

    expect(byBucket.morning.games).toBe(2);
    expect(byBucket.morning.winRatePct).toBe(100);
    expect(byBucket.afternoon.games).toBe(2);
    expect(byBucket.afternoon.winRatePct).toBe(50);
    expect(byBucket.evening.games).toBe(1);
    expect(byBucket.evening.winRatePct).toBe(0);
    expect(byBucket.evening.scorePct).toBe(50);
    expect(byBucket.night.games).toBe(2);
    expect(byBucket.night.winRatePct).toBe(0);
    expect(summary.bestTimeOfDay).toBe('morning');
  });

  it('computes phase accuracy (opening/middlegame/endgame), per-piece accuracy & blunders via chess.js replay, and derived skill radar scores', () => {
    // Low-material endgame detection helper check
    expect(computeNonPawnMaterial('4k3/5p2/8/8/8/8/5P2/4RK2 w - - 0 40')).toBe(5);
    expect(classifyGamePhase(10, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe('opening');
    expect(classifyGamePhase(32, 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 16')).toBe('middlegame');
    expect(classifyGamePhase(32, '4k3/5p2/8/8/8/8/5P2/4RK2 w - - 16 16')).toBe('endgame');
    expect(classifyGamePhase(65)).toBe('endgame');

    // Game 1: White plays opening moves with all 6 piece types (p, n, b, k via O-O, r, q)
    // and plays a sharp opening (high accuracy) with one deliberate knight blunder on ply 13.
    const openingGameMoves = [
      'e4', 'e5',       // 1-2: p
      'Nf3', 'Nc6',     // 3-4: n
      'Bc4', 'Bc5',     // 5-6: b
      'O-O', 'Nf6',     // 7-8: k (castling)
      'Re1', 'O-O',     // 9-10: r
      'Qe2', 'd6',      // 11-12: q
      'Ng5', 'h6',      // 13-14: n (blunder by White at ply 13, opponent blunder at ply 14 ignored)
    ];

    const game1Built = buildAnalyzedMoves(openingGameMoves, {
      1: { quality: 'book', accuracy: 98 },      // w p (opening)
      3: { quality: 'best', accuracy: 96 },      // w n (opening)
      5: { quality: 'great', accuracy: 97 },     // w b (opening)
      7: { quality: 'best', accuracy: 95 },      // w k (opening)
      9: { quality: 'best', accuracy: 94 },      // w r (opening)
      11: { quality: 'brilliant', accuracy: 100 }, // w q (opening)
      13: { quality: 'blunder', accuracy: 18 },  // w n (opening blunder)
      14: { quality: 'blunder', accuracy: 5 },   // black move — MUST NOT count for White player!
    });

    // Game 2: A pure low-material endgame starting from custom FEN (K+R+P vs K+R+P -> non-pawn material = 10 <= 20)
    // where White blunders repeatedly in the endgame so endgame accuracy is very low.
    const endgameStartFen = '4k3/5p2/8/8/8/8/4PP2/3R1K2 w - - 0 35';
    const endgameChess = new Chess(endgameStartFen);
    const endgameSans = ['Rd4', 'Ke7', 'Re4+', 'Kd6', 'Kg2', 'Kd5'];
    const endgameAnalyses: AnalyzedMoveRecord[] = [];
    for (let i = 0; i < endgameSans.length; i++) {
      const moved = endgameChess.move(endgameSans[i]);
      expect(moved).not.toBeNull();
      const ply = 61 + i; // 61, 62, 63, 64, 65, 66 (odd = White, even = Black)
      const isWhite = ply % 2 === 1;
      endgameAnalyses.push({
        ply,
        san: moved!.san,
        uci: `${moved!.from}${moved!.to}`,
        fenAfter: endgameChess.fen(),
        evalWhiteCp: 0,
        scoreDisplay: '0.0',
        classification: isWhite
          ? makeClassification(i === 0 ? 'blunder' : 'mistake', i === 0 ? 20 : 45)
          : makeClassification('best', 95),
      });
    }

    const games: GameRecord[] = [
      makeGame({
        id: 'game-opening-pieces',
        playerColor: 'w',
        result: 'win',
        accuracy: 88,
        movesCount: openingGameMoves.length,
        ...game1Built,
      }),
      makeGame({
        id: 'game-endgame-weak',
        playerColor: 'w',
        result: 'loss',
        accuracy: 38,
        movesCount: 66,
        pgn: `[FEN "${endgameStartFen}"]\n\n35. Rd4 Ke7 36. Re4+ Kd6 37. Kg2 Kd5`,
        finalFen: endgameChess.fen(),
        moveAnalyses: endgameAnalyses,
      }),
    ];

    const summary = computeLocalInsights(games);

    // Every piece key p, n, b, r, q, k has tracked player moves
    expect(summary.pieceAccuracy.p.moves).toBe(1);
    expect(summary.pieceAccuracy.p.avgAccuracy).toBe(98);

    expect(summary.pieceAccuracy.n.moves).toBe(2); // Nf3 (96) + Ng5 (18)
    expect(summary.pieceAccuracy.n.blunders).toBe(1);
    expect(summary.pieceAccuracy.n.avgAccuracy).toBe(57);

    expect(summary.pieceAccuracy.b.moves).toBe(1);
    expect(summary.pieceAccuracy.b.bestOrGreat).toBe(1);

    expect(summary.pieceAccuracy.q.moves).toBe(1);
    expect(summary.pieceAccuracy.q.brilliants).toBe(1);

    expect(summary.pieceAccuracy.r.moves).toBe(3); // Re1 (94) + Rd4 (20) + Re4+ (45)
    expect(summary.pieceAccuracy.r.blunders).toBe(1);

    expect(summary.pieceAccuracy.k.moves).toBe(2); // O-O (95) + Kg2 (45)
    expect(summary.pieceAccuracy.k.avgAccuracy).toBe(70);

    // Opponent's blunder on ply 14 was NOT counted in player's total blunders (only Ng5 + Rd4 = 2)
    expect(summary.totalBlunders).toBe(2);

    // Phase accuracy reflects strong opening (~85.4) vs weak endgame (~36.7)
    expect(summary.phaseAccuracy.opening.moves).toBe(7);
    expect(summary.phaseAccuracy.opening.avgAccuracy).toBeGreaterThan(80);
    expect(summary.phaseAccuracy.endgame.moves).toBe(3);
    expect(summary.phaseAccuracy.endgame.avgAccuracy).toBeLessThan(45);

    // Derived skill radar scores are bounded 0..100 and clearly reflect openings >> endgames
    const skills = summary.derivedSkills;
    for (const val of Object.values(skills)) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(100);
    }
    expect(skills.openings).toBeGreaterThan(skills.endgames + 25);
  });
});
