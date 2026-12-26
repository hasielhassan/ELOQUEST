import { describe, expect, it } from 'vitest';
import { ChessRules } from '../chess/ChessRules';
import {
  classifyMove,
  computeAverageAccuracy,
  cpToWinPercent,
  formatEngineScore,
} from '../chess/MoveClassifier';
import { parseBestMoveLine, parseInfoLine } from '../engine/UciParser';
import {
  calculateEloDelta,
  computeNextStreak,
  getLevelFromXp,
  isProvisionalRating,
  updateRatingDeviationAfterGame,
} from '../training/RatingEngine';
import {
  createInitialGlicko2State,
  evaluatePlacementAttempt,
  finalizePlacement,
  getFenTurn,
  MAX_PLACEMENT_PUZZLES,
  MIN_PLACEMENT_PUZZLES,
  puzzleRatingToGameElo,
  selectNextPlacementPuzzle,
  shouldStopPlacement,
  updateGlicko2,
  type PlacementResponse,
} from '../training/PlacementEngine';
import {
  createDefaultState,
  exportUserStateJson,
  parseImportedStateJson,
} from '../storage/Persistence';
import { getDueCardIds, reviewSrsCard } from '../training/SrsScheduler';
import { DIAGNOSTIC_TESTS } from '../../data/diagnostic';
import { PUZZLE_BANK } from '../../data/puzzles';

describe('ChessRules', () => {
  it('validates legal opening moves and converts UCI lines to SAN', () => {
    const r = new ChessRules();
    const move = r.makeMove('e2', 'e4');
    expect(move?.san).toBe('e4');
    expect(r.turn()).toBe('b');

    const line = r.uciLineToSan(['e7e5', 'g1f3', 'b8c6']);
    expect(line).toEqual(['e5', 'Nf3', 'Nc6']);
  });

  it('detects promotion moves and checkmate status', () => {
    const promoBoard = new ChessRules('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    expect(promoBoard.isPromotionMove('a7', 'a8')).toBe(true);
    const promoted = promoBoard.makeMove('a7', 'a8', 'q');
    expect(promoted?.san).toBe('a8=Q+');

    const mateBoard = new ChessRules('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
    mateBoard.makeUciMove('d1d8');
    expect(mateBoard.getStatus()).toEqual({
      over: true,
      type: 'checkmate',
      winner: 'w',
    });
  });
});

describe('UciParser', () => {
  it('parses Stockfish info lines and normalizes Black-to-move scores to White perspective', () => {
    const whiteLine = parseInfoLine(
      'info depth 14 seldepth 20 multipv 1 score cp 45 nodes 12345 pv e2e4 e7e5 g1f3',
      'w',
    );
    expect(whiteLine).not.toBeNull();
    expect(whiteLine?.score).toEqual({ type: 'cp', value: 45 });
    expect(whiteLine?.pv).toEqual(['e2e4', 'e7e5', 'g1f3']);

    const blackLine = parseInfoLine(
      'info depth 12 multipv 2 score mate 2 pv d8h4 g2g3 h4e4',
      'b',
    );
    expect(blackLine?.score).toEqual({ type: 'mate', value: -2 });
    expect(blackLine?.multipv).toBe(2);
  });

  it('parses bestmove lines cleanly', () => {
    expect(parseBestMoveLine('bestmove e2e4 ponder e7e5')).toEqual({
      bestMove: 'e2e4',
      ponder: 'e7e5',
    });
    expect(parseBestMoveLine('bestmove (none)')).toEqual({
      bestMove: null,
      ponder: null,
    });
  });
});

describe('MoveClassifier', () => {
  it('classifies brilliant, best, and blunder moves accurately', () => {
    expect(formatEngineScore({ type: 'cp', value: 145 })).toBe('+1.5');
    expect(formatEngineScore({ type: 'mate', value: -3 })).toBe('-M3');
    expect(cpToWinPercent(0)).toBeCloseTo(50, 1);

    const brilliant = classifyMove({
      moverColor: 'w',
      playedUci: 'a4e8',
      bestUci: 'a4e8',
      scoreBeforeWhite: { type: 'mate', value: 2 },
      scoreAfterWhite: { type: 'mate', value: 1 },
      isTacticalStrike: true,
    });
    expect(brilliant.quality).toBe('brilliant');
    expect(brilliant.symbol).toBe('!!');

    const blunder = classifyMove({
      moverColor: 'w',
      playedUci: 'f2f3',
      bestUci: 'g1f3',
      scoreBeforeWhite: { type: 'cp', value: 50 },
      scoreAfterWhite: { type: 'cp', value: -450 },
    });
    expect(blunder.quality).toBe('blunder');
    expect(blunder.symbol).toBe('??');
    expect(computeAverageAccuracy([100, 80])).toBe(90);
  });
});

describe('SrsScheduler & RatingEngine', () => {
  it('schedules SM-2 intervals and detects due cards', () => {
    const now = 1_700_000_000_000;
    const c1 = reviewSrsCard(undefined, 'p1', 5, now);
    expect(c1.repetitions).toBe(1);
    expect(c1.intervalDays).toBe(1);

    const c2 = reviewSrsCard(c1, 'p1', 5, now + 86_400_000);
    expect(c2.repetitions).toBe(2);
    expect(c2.intervalDays).toBe(4);

    const due = getDueCardIds({ p1: c1 }, ['p1', 'p2'], now + 2 * 86_400_000);
    expect(due).toEqual(['p1']);
  });

  it('tracks real calendar streaks, Elo deltas, and provisional RD convergence', () => {
    expect(computeNextStreak(3, '2026-12-20', '2026-12-21')).toEqual({
      streak: 4,
      lastActiveDate: '2026-12-21',
    });
    expect(computeNextStreak(4, '2026-12-18', '2026-12-21')).toEqual({
      streak: 1,
      lastActiveDate: '2026-12-21',
    });
    expect(calculateEloDelta(900, 1150, 'win', 5)).toBeGreaterThan(20);
    // Provisional players get stronger K-factor adjustments
    const provisionalGain = calculateEloDelta(900, 1150, 'win', 1, 180);
    const establishedGain = calculateEloDelta(900, 1150, 'win', 25, 75);
    expect(provisionalGain).toBeGreaterThan(establishedGain);
    expect(isProvisionalRating(120, 2)).toBe(true);
    expect(isProvisionalRating(80, 10)).toBe(false);
    expect(updateRatingDeviationAfterGame(150)).toBeLessThan(150);
    expect(getLevelFromXp(500)).toBe(3);
  });
});

describe('Glicko-2 CAT PlacementEngine', () => {
  it('applies 2-try penalty, multi-move partial credit, and AFK-safe time bounds', () => {
    const multiMove = DIAGNOSTIC_TESTS.find((d) => d.solution.length >= 3)!;
    const fastClean = evaluatePlacementAttempt({
      puzzle: multiMove,
      solved: true,
      skipped: false,
      playerPliesCompleted: 2,
      wrongMoves: 0,
      solveTimeSec: 5,
    });
    expect(fastClean.score).toBe(1);
    expect(fastClean.effectiveRating).toBeGreaterThan(multiMove.rating);

    const slowClean = evaluatePlacementAttempt({
      puzzle: multiMove,
      solved: true,
      skipped: false,
      playerPliesCompleted: 2,
      wrongMoves: 0,
      solveTimeSec: 300,
    });
    expect(slowClean.score).toBeGreaterThanOrEqual(0.8);
    expect(slowClean.score).toBeLessThan(1);

    const secondTrySolve = evaluatePlacementAttempt({
      puzzle: multiMove,
      solved: true,
      skipped: false,
      playerPliesCompleted: 2,
      wrongMoves: 1,
      solveTimeSec: 18,
    });
    expect(secondTrySolve.score).toBeLessThan(0.5);
    expect(secondTrySolve.score).toBeGreaterThan(0.2);

    const partialMultiMove = evaluatePlacementAttempt({
      puzzle: multiMove,
      solved: false,
      skipped: false,
      playerPliesCompleted: 1,
      wrongMoves: 2,
      solveTimeSec: 20,
    });
    expect(partialMultiMove.score).toBeGreaterThan(0.2);
    expect(partialMultiMove.score).toBeLessThan(0.55);

    const fullMiss = evaluatePlacementAttempt({
      puzzle: multiMove,
      solved: false,
      skipped: true,
      playerPliesCompleted: 0,
      wrongMoves: 0,
      solveTimeSec: 10,
    });
    expect(fullMiss.score).toBe(0);
  });

  it('converges accurately in 12–15 puzzles across beginner, intermediate, and strong profiles', () => {
    const simulate = (
      experience: 'new' | 'beginner' | 'intermediate' | 'club',
      truePuzzleStrength: number,
    ) => {
      let state = createInitialGlicko2State(experience);
      const history: PlacementResponse[] = [];

      while (
        !shouldStopPlacement(
          history.length,
          state.rd,
          DIAGNOSTIC_TESTS.length - history.length,
        )
      ) {
        const next = selectNextPlacementPuzzle(DIAGNOSTIC_TESTS, state, history);
        if (!next) break;
        const solvedClean = truePuzzleStrength >= next.rating;
        const closeSecondTry =
          !solvedClean && truePuzzleStrength >= next.rating - 100;
        const evalRes = evaluatePlacementAttempt({
          puzzle: next,
          solved: solvedClean || closeSecondTry,
          skipped: false,
          playerPliesCompleted:
            solvedClean || closeSecondTry
              ? Math.ceil(next.solution.length / 2)
              : 0,
          wrongMoves: solvedClean ? 0 : closeSecondTry ? 1 : 2,
          solveTimeSec: next.medianTimeSec,
        });
        const resp: PlacementResponse = {
          puzzleId: next.id,
          puzzleRating: next.rating,
          puzzleRd: next.rd,
          effectiveRating: evalRes.effectiveRating,
          skill: next.skill,
          motif: next.motif,
          color: getFenTurn(next.fen),
          solved: solvedClean || closeSecondTry,
          skipped: false,
          playerPliesTotal: Math.ceil(next.solution.length / 2),
          playerPliesCompleted:
            solvedClean || closeSecondTry
              ? Math.ceil(next.solution.length / 2)
              : 0,
          wrongMoves: solvedClean ? 0 : closeSecondTry ? 1 : 2,
          solveTimeSec: next.medianTimeSec,
          medianTimeSec: next.medianTimeSec,
          score: evalRes.score,
        };
        history.push(resp);
        state = updateGlicko2(state, [
          {
            opponentRating: resp.effectiveRating,
            opponentRd: resp.puzzleRd,
            score: resp.score,
          },
        ]);
      }

      const summary = finalizePlacement(experience, state, history);
      return { summary, history };
    };

    // Even if a true beginner selects 'club', CAT overrides and places them low
    const beginner = simulate('club', 760);
    expect(beginner.history.length).toBeGreaterThanOrEqual(MIN_PLACEMENT_PUZZLES);
    expect(beginner.history.length).toBeLessThanOrEqual(MAX_PLACEMENT_PUZZLES);
    expect(beginner.summary.gameElo).toBeGreaterThanOrEqual(400);
    expect(beginner.summary.gameElo).toBeLessThanOrEqual(660);

    // Solid intermediate (~1350 puzzle strength -> ~940–1080 Game ELO)
    const intermediate = simulate('beginner', 1350);
    expect(intermediate.summary.gameElo).toBeGreaterThanOrEqual(850);
    expect(intermediate.summary.gameElo).toBeLessThanOrEqual(1120);

    // Ensure theme diversity across the test
    const uniqueSkills = new Set(intermediate.history.map((h) => h.skill));
    expect(uniqueSkills.size).toBeGreaterThanOrEqual(4);

    // Strong club player (~2000 puzzle strength -> ~1420–1680 Game ELO)
    const strong = simulate('intermediate', 2000);
    expect(strong.summary.gameElo).toBeGreaterThanOrEqual(1380);
    expect(strong.summary.gameElo).toBeLessThanOrEqual(1700);
    expect(strong.summary.gameElo).toBeLessThan(strong.summary.puzzleRating);
  });

  it('maps puzzle rating downward realistically to game Elo', () => {
    expect(puzzleRatingToGameElo(700)).toBeLessThan(500);
    expect(puzzleRatingToGameElo(1300)).toBeGreaterThan(900);
    expect(puzzleRatingToGameElo(1300)).toBeLessThan(1000);
    expect(puzzleRatingToGameElo(1900)).toBeGreaterThan(1400);
    expect(puzzleRatingToGameElo(1900)).toBeLessThan(1500);
  });
});

describe('Pedagogical Dataset Integrity', () => {
  it('verifies every puzzle FEN and UCI move sequence is 100% FIDE legal', () => {
    for (const p of PUZZLE_BANK) {
      const rules = new ChessRules();
      expect(rules.loadFen(p.fen), `Invalid FEN in puzzle ${p.id}`).toBe(true);
      for (const uci of p.moves) {
        const res = rules.makeUciMove(uci);
        expect(res, `Illegal move ${uci} in puzzle ${p.id}`).not.toBeNull();
      }
    }
  });

  it('verifies every onboarding CAT diagnostic test is 100% FIDE legal and distinct from PUZZLE_BANK', () => {
    expect(DIAGNOSTIC_TESTS.length).toBeGreaterThanOrEqual(30);
    const puzzleFens = new Set(PUZZLE_BANK.map((p) => p.fen));
    const seenIds = new Set<string>();
    let blackCount = 0;

    for (const d of DIAGNOSTIC_TESTS) {
      expect(seenIds.has(d.id), `Duplicate diagnostic id ${d.id}`).toBe(false);
      seenIds.add(d.id);
      expect(puzzleFens.has(d.fen), `Diagnostic ${d.id} duplicates PUZZLE_BANK FEN`).toBe(false);

      const rules = new ChessRules();
      expect(rules.loadFen(d.fen), `Invalid FEN in diagnostic ${d.id}`).toBe(true);
      if (rules.turn() === 'b') blackCount += 1;

      for (const uci of d.solution) {
        const res = rules.makeUciMove(uci);
        expect(res, `Illegal move ${uci} in diagnostic ${d.id}`).not.toBeNull();
      }
    }

    expect(blackCount).toBeGreaterThanOrEqual(8);
  });
});

describe('Persistence Backup Import Hardening', () => {
  it('clamps out-of-range numeric fields, validates enums, caps arrays, and strips prototype pollution/unknown keys', () => {
    const raw = JSON.stringify({
      app: 'ELOQUEST',
      state: {
        elo: 99999,
        ratingDeviation: 10,
        xp: -500,
        level: 999999,
        streak: -42,
        puzzleRushBest: 9999,
        gamesPlayed: -3,
        wins: 2_000_000,
        draws: -1,
        losses: 10,
        name: '  A Very Long Display Name Exceeding 24 Chars\u0000\u0007  ',
        locale: 'fr',
        appTheme: 'neon',
        boardTheme: 'invalid',
        preferredMethodology: 'unknown',
        skills: { tactics: 250, openings: -20, endgames: 50, vision: NaN, precision: 100 },
        methodologyScores: { tactical: 500, traps: -10, woodpecker: 80, positional: 74 },
        eloHistory: Array.from({ length: 40 }, (_, i) => i * 200),
        accuracyHistory: Array.from({ length: 40 }, (_, i) => i * 10),
        completedNodes: Array.from({ length: 600 }, (_, i) => `node_${i}`),
        completedPuzzles: Array.from({ length: 600 }, (_, i) => `puz_${i}`),
        gameArchive: Array.from({ length: 80 }, (_, i) => ({
          id: `g_${i}`,
          playedAt: 1700000000000,
          mode: 'invalid-mode',
          playerColor: 'z',
          opponentName: 'Bot',
          opponentElo: 9999,
          timeControlLabel: '10 min',
          result: 'hacked',
          termination: 'checkmate',
          accuracy: 150,
          eloDelta: 9999,
          pgn: '1. e4 e5',
          finalFen: '8/8/8/8/8/8/8/8 w - - 0 1',
          movesCount: 2,
          injectedField: 'bad',
        })),
        srsCards: {
          p1: {
            itemId: 'p1',
            repetitions: 3,
            intervalDays: 999999,
            easeFactor: 99,
            dueAt: 1700000000000,
            lastReviewedAt: 1700000000000,
            lapses: -5,
          },
          constructor: { itemId: 'bad' },
          prototype: { itemId: 'bad' },
        },
        injectedTopLevel: 'should-be-stripped',
      },
    });
    // Inject raw __proto__ key into JSON payload to test prototype pollution defense
    const poisonedRaw = raw.replace(
      '"injectedTopLevel":"should-be-stripped"',
      '"__proto__":{"polluted":true},"injectedTopLevel":"should-be-stripped"',
    );

    const imported = parseImportedStateJson(poisonedRaw);
    expect(imported).not.toBeNull();
    expect(imported!.elo).toBe(2600);
    expect(imported!.ratingDeviation).toBe(45);
    expect(imported!.xp).toBe(0);
    expect(imported!.level).toBe(25_000);
    expect(imported!.streak).toBe(0);
    expect(imported!.puzzleRushBest).toBe(500);
    expect(imported!.gamesPlayed).toBe(0);
    expect(imported!.wins).toBe(1_000_000);
    expect(imported!.draws).toBe(0);
    expect(imported!.losses).toBe(10);
    expect(imported!.name.length).toBeLessThanOrEqual(24);
    expect(imported!.name).not.toContain('\u0000');
    expect(imported!.locale).toBe('en');
    expect(imported!.appTheme).toBe('light');
    expect(imported!.boardTheme).toBe('forest');
    expect(imported!.preferredMethodology).toBe('tactical');
    expect(imported!.skills.tactics).toBe(100);
    expect(imported!.skills.openings).toBe(0);
    expect(imported!.skills.endgames).toBe(50);
    expect(imported!.methodologyScores.tactical).toBe(100);
    expect(imported!.methodologyScores.traps).toBe(0);
    expect(imported!.eloHistory.length).toBe(20);
    expect(imported!.eloHistory.every((v) => v >= 400 && v <= 2600)).toBe(true);
    expect(imported!.accuracyHistory.length).toBe(20);
    expect(imported!.accuracyHistory.every((v) => v >= 0 && v <= 100)).toBe(true);
    expect(imported!.completedNodes.length).toBe(500);
    expect(imported!.completedPuzzles.length).toBe(500);
    expect(imported!.gameArchive.length).toBe(50);
    expect(imported!.gameArchive[0].mode).toBe('stockfish');
    expect(imported!.gameArchive[0].playerColor).toBe('w');
    expect(imported!.gameArchive[0].result).toBe('draw');
    expect(imported!.gameArchive[0].accuracy).toBe(100);
    expect(imported!.gameArchive[0].eloDelta).toBe(500);
    expect('injectedField' in imported!.gameArchive[0]).toBe(false);
    expect(imported!.srsCards.p1.easeFactor).toBe(5.0);
    expect(imported!.srsCards.p1.lapses).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(imported!.srsCards, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(imported!.srsCards, 'prototype')).toBe(false);
    expect('injectedTopLevel' in imported!).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('rejects oversized, malformed, or non-numeric backups', () => {
    expect(parseImportedStateJson('')).toBeNull();
    expect(parseImportedStateJson('not json')).toBeNull();
    expect(parseImportedStateJson('{"elo":"1200","xp":50}')).toBeNull();
    expect(parseImportedStateJson('[]')).toBeNull();
    expect(parseImportedStateJson('a'.repeat(1024 * 1024 + 1))).toBeNull();

    const valid = createDefaultState();
    const roundTrip = parseImportedStateJson(exportUserStateJson(valid));
    expect(roundTrip).not.toBeNull();
    expect(roundTrip!.elo).toBe(valid.elo);
    expect(roundTrip!.xp).toBe(valid.xp);
  });
});
