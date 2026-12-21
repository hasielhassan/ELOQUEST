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
} from '../training/RatingEngine';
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

  it('tracks real calendar streaks and Elo deltas', () => {
    expect(computeNextStreak(3, '2026-12-20', '2026-12-21')).toEqual({
      streak: 4,
      lastActiveDate: '2026-12-21',
    });
    expect(computeNextStreak(4, '2026-12-18', '2026-12-21')).toEqual({
      streak: 1,
      lastActiveDate: '2026-12-21',
    });
    expect(calculateEloDelta(900, 1150, 'win', 5)).toBeGreaterThan(20);
    expect(getLevelFromXp(500)).toBe(3);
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

  it('verifies every onboarding diagnostic test is 100% FIDE legal', () => {
    for (const d of DIAGNOSTIC_TESTS) {
      const rules = new ChessRules();
      expect(rules.loadFen(d.fen), `Invalid FEN in diagnostic ${d.id}`).toBe(true);
      for (const uci of d.solution) {
        const res = rules.makeUciMove(uci);
        expect(res, `Illegal move ${uci} in diagnostic ${d.id}`).not.toBeNull();
      }
    }
  });
});
