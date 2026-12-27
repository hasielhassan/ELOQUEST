import { describe, expect, it } from 'vitest';
import {
  evaluateConditionalChain,
  MAX_CONDITIONAL_CHAIN,
  normalizeFenKey,
} from '../../../worker/daily-chess';
import { ChessRules, STARTING_FEN } from '../chess/ChessRules';

function playSequence(moves: string[]): { fen: string; pgn: string; fenKey: string } {
  const rules = new ChessRules(STARTING_FEN);
  for (const uci of moves) {
    const res = rules.makeUciMove(uci);
    if (!res) {
      throw new Error(`Test setup failed on move ${uci}`);
    }
  }
  return {
    fen: rules.fen(),
    pgn: rules.pgn(),
    fenKey: normalizeFenKey(rules.fen()),
  };
}

describe('Daily Correspondence Chess Conditional Move Chain Evaluation', () => {
  it('applies a single matching conditional reply synchronously (both 4-field key and full FEN)', () => {
    const afterE4 = playSequence(['e2e4']);

    // Match via normalized 4-field fen_key
    const mapByKey = new Map<string, string>([[afterE4.fenKey, 'e7e5']]);
    const res1 = evaluateConditionalChain(afterE4.fen, mapByKey, MAX_CONDITIONAL_CHAIN, afterE4.pgn);

    expect(res1.appliedMoves).toHaveLength(1);
    expect(res1.appliedMoves[0].uci).toBe('e7e5');
    expect(res1.appliedMoves[0].san).toBe('e5');
    expect(res1.appliedMoves[0].playedByColor).toBe('b');
    expect(res1.finalTurn).toBe('w');
    expect(res1.gameStatus.over).toBe(false);

    // Match via exact 6-field FEN
    const res2 = evaluateConditionalChain(afterE4.fen, { [afterE4.fen]: 'c7c5' });
    expect(res2.appliedMoves).toHaveLength(1);
    expect(res2.appliedMoves[0].san).toBe('c5');
    expect(res2.finalTurn).toBe('w');
  });

  it('evaluates multi-ply chained conditional replies in sequence across alternating turns', () => {
    const afterE4 = playSequence(['e2e4']);
    const afterE5 = playSequence(['e2e4', 'e7e5']);
    const afterNf3 = playSequence(['e2e4', 'e7e5', 'g1f3']);
    const afterNc6 = playSequence(['e2e4', 'e7e5', 'g1f3', 'b8c6']);

    const chainMap = new Map<string, string>([
      [afterE4.fenKey, 'e7e5'],
      [afterE5.fenKey, 'g1f3'],
      [afterNf3.fenKey, 'b8c6'],
      [afterNc6.fenKey, 'f1b5'],
    ]);

    const res = evaluateConditionalChain(afterE4.fen, chainMap, MAX_CONDITIONAL_CHAIN, afterE4.pgn);

    expect(res.appliedMoves.map((m) => m.uci)).toEqual(['e7e5', 'g1f3', 'b8c6', 'f1b5']);
    expect(res.appliedMoves.map((m) => m.san)).toEqual(['e5', 'Nf3', 'Nc6', 'Bb5']);
    expect(res.appliedMoves.map((m) => m.playedByColor)).toEqual(['b', 'w', 'b', 'w']);
    expect(res.finalTurn).toBe('b');
    expect(res.finalPgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5');
  });

  it('safely ignores invalid or illegal conditional replies and stops the chain cleanly', () => {
    const afterE4 = playSequence(['e2e4']);
    const afterE5 = playSequence(['e2e4', 'e7e5']);

    // First entry is illegal right away
    const immediateInvalid = evaluateConditionalChain(afterE4.fen, {
      [afterE4.fenKey]: 'e7e4',
    });
    expect(immediateInvalid.appliedMoves).toHaveLength(0);
    expect(immediateInvalid.finalFen).toBe(afterE4.fen);
    expect(immediateInvalid.finalTurn).toBe('b');

    // First entry is valid, second entry is malformed/illegal -> applies first and stops cleanly
    const partialChain = evaluateConditionalChain(afterE4.fen, {
      [afterE4.fenKey]: 'e7e5',
      [afterE5.fenKey]: 'a1a8',
    });
    expect(partialChain.appliedMoves).toHaveLength(1);
    expect(partialChain.appliedMoves[0].uci).toBe('e7e5');
    expect(partialChain.finalTurn).toBe('w');
  });

  it('enforces the maxSteps and MAX_CONDITIONAL_CHAIN guard against long or repeating chains', () => {
    // Build a 10-ply legal opening line, then cap with maxSteps = 3 and MAX_CONDITIONAL_CHAIN = 8
    const moves = [
      'e2e4',
      'e7e5',
      'g1f3',
      'b8c6',
      'f1c4',
      'g8f6',
      'd2d3',
      'f8c5',
      'c2c3',
      'd7d6',
      'b1d2',
    ];
    const condMap = new Map<string, string>();
    const rules = new ChessRules(STARTING_FEN);
    for (const uci of moves) {
      condMap.set(normalizeFenKey(rules.fen()), uci);
      expect(rules.makeUciMove(uci)).not.toBeNull();
    }

    // Custom smaller maxSteps = 3
    const cappedAt3 = evaluateConditionalChain(STARTING_FEN, condMap, 3);
    expect(cappedAt3.appliedMoves).toHaveLength(3);
    expect(cappedAt3.appliedMoves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5', 'g1f3']);

    // Passing a value larger than MAX_CONDITIONAL_CHAIN is still strictly bounded at MAX_CONDITIONAL_CHAIN (8)
    const cappedAtMax = evaluateConditionalChain(STARTING_FEN, condMap, 50);
    expect(MAX_CONDITIONAL_CHAIN).toBe(8);
    expect(cappedAtMax.appliedMoves).toHaveLength(MAX_CONDITIONAL_CHAIN);
  });

  it('stops evaluating immediately when a conditional reply delivers checkmate', () => {
    // Fool's mate setup: 1. f3 e5 2. g4 -> Black conditional Qh4# ends the game
    const beforeMate = playSequence(['f2f3', 'e7e5', 'g2g4']);
    const condMap = new Map<string, string>([
      [beforeMate.fenKey, 'd8h4'],
    ]);

    const res = evaluateConditionalChain(
      beforeMate.fen,
      condMap,
      MAX_CONDITIONAL_CHAIN,
      beforeMate.pgn,
    );
    expect(res.appliedMoves).toHaveLength(1);
    expect(res.appliedMoves[0].san).toBe('Qh4#');
    expect(res.gameStatus.over).toBe(true);
    expect(res.gameStatus.type).toBe('checkmate');
    expect(res.gameStatus.winner).toBe('b');
  });
});
