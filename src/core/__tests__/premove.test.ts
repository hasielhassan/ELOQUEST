import { describe, expect, it } from 'vitest';
import { STARTING_FEN } from '../chess/ChessRules';
import {
  getPseudoLegalPremoveTargets,
  isPremoveExecutable,
  needsPremovePromotion,
} from '../chess/premove';

describe('premove helpers', () => {
  describe('getPseudoLegalPremoveTargets', () => {
    it('returns forward 1, forward 2, and diagonal captures for pawns on start rank', () => {
      const whiteTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'e2', 'w');
      expect(whiteTargets.sort()).toEqual(['d3', 'e3', 'e4', 'f3']);

      const blackTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'd7', 'b');
      expect(blackTargets.sort()).toEqual(['c6', 'd5', 'd6', 'e6']);

      // Edge-file pawn should not wrap around
      const edgeTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'a2', 'w');
      expect(edgeTargets.sort()).toEqual(['a3', 'a4', 'b3']);
    });

    it('omits double-step for pawns that already left their start rank', () => {
      const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
      const whiteTargets = getPseudoLegalPremoveTargets(fen, 'e4', 'w');
      expect(whiteTargets.sort()).toEqual(['d5', 'e5', 'f5']);

      const blackTargets = getPseudoLegalPremoveTargets(fen, 'e5', 'b');
      expect(blackTargets.sort()).toEqual(['d4', 'e4', 'f4']);
    });

    it('returns all in-bounds L-jumps for knights regardless of friendly pieces', () => {
      const fen = '4k3/8/8/8/3N4/8/8/4K3 b - - 0 1';
      expect(getPseudoLegalPremoveTargets(fen, 'd4', 'w').sort()).toEqual([
        'b3',
        'b5',
        'c2',
        'c6',
        'e2',
        'e6',
        'f3',
        'f5',
      ]);

      // Knight on b1 in starting position can premove to d2 even though friendly pawn sits there
      expect(getPseudoLegalPremoveTargets(STARTING_FEN, 'b1', 'w').sort()).toEqual([
        'a3',
        'c3',
        'd2',
      ]);
    });

    it('generates full unobstructed rays for sliding pieces (rook, bishop, queen)', () => {
      // Rook on a1 in starting position sees full a-file and 1st rank
      const rookTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'a1', 'w');
      expect(rookTargets).toHaveLength(14);
      expect(rookTargets).toContain('a8');
      expect(rookTargets).toContain('h1');
      expect(rookTargets).toContain('a2');

      // Bishop on c1 sees both diagonals to board edge
      const bishopTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'c1', 'w');
      expect(bishopTargets.sort()).toEqual(['a3', 'b2', 'd2', 'e3', 'f4', 'g5', 'h6']);

      // Queen on d1 sees file, rank, and both diagonals (7 + 7 + 3 + 4 = 21 squares)
      const queenTargets = getPseudoLegalPremoveTargets(STARTING_FEN, 'd1', 'w');
      expect(queenTargets).toHaveLength(21);
      expect(queenTargets).toContain('d8');
      expect(queenTargets).toContain('a4');
      expect(queenTargets).toContain('h5');
    });

    it('includes 1-square king moves and home-rank castling targets based on rights', () => {
      const bothRights = 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1';
      expect(getPseudoLegalPremoveTargets(bothRights, 'e1', 'w').sort()).toEqual([
        'c1',
        'd1',
        'd2',
        'e2',
        'f1',
        'f2',
        'g1',
      ]);
      expect(getPseudoLegalPremoveTargets(bothRights, 'e8', 'b').sort()).toEqual([
        'c8',
        'd7',
        'd8',
        'e7',
        'f7',
        'f8',
        'g8',
      ]);

      // Only kingside right
      const kingsideOnly = 'r3k2r/8/8/8/8/8/8/R3K2R b Kk - 0 1';
      const wTargets = getPseudoLegalPremoveTargets(kingsideOnly, 'e1', 'w');
      expect(wTargets).toContain('g1');
      expect(wTargets).not.toContain('c1');

      // No castling rights
      const noRights = '4k3/8/8/8/8/8/8/4K3 b - - 0 1';
      const noCastleTargets = getPseudoLegalPremoveTargets(noRights, 'e1', 'w');
      expect(noCastleTargets).not.toContain('g1');
      expect(noCastleTargets).not.toContain('c1');
    });

    it('returns empty array for empty squares, opponent pieces, or invalid inputs', () => {
      expect(getPseudoLegalPremoveTargets(STARTING_FEN, 'e4', 'w')).toEqual([]);
      expect(getPseudoLegalPremoveTargets(STARTING_FEN, 'e7', 'w')).toEqual([]);
      expect(getPseudoLegalPremoveTargets(STARTING_FEN, 'z9', 'w')).toEqual([]);
      expect(getPseudoLegalPremoveTargets('invalid-fen', 'e2', 'w')).toEqual([]);
    });
  });

  describe('needsPremovePromotion', () => {
    it('detects white and black pawn promotion premoves accurately', () => {
      const fen = '4k3/4P3/8/8/8/8/1p6/4K3 b - - 0 1';
      expect(needsPremovePromotion(fen, 'e7', 'e8', 'w')).toBe(true);
      expect(needsPremovePromotion(fen, 'e7', 'd8', 'w')).toBe(true);
      expect(needsPremovePromotion(fen, 'e7', 'f8', 'w')).toBe(true);
      expect(needsPremovePromotion(fen, 'e7', 'a8', 'w')).toBe(false);

      expect(needsPremovePromotion(fen, 'b2', 'b1', 'b')).toBe(true);
      expect(needsPremovePromotion(fen, 'b2', 'a1', 'b')).toBe(true);
      expect(needsPremovePromotion(fen, 'b2', 'c1', 'b')).toBe(true);
      expect(needsPremovePromotion(fen, 'b2', 'h1', 'b')).toBe(false);
    });

    it('returns false for non-promotion pawn moves and non-pawns', () => {
      const fen = '4k3/R3P3/3P4/8/8/8/8/4K3 b - - 0 1';
      expect(needsPremovePromotion(fen, 'd6', 'd7', 'w')).toBe(false);
      expect(needsPremovePromotion(fen, 'a7', 'a8', 'w')).toBe(false);
      expect(needsPremovePromotion(fen, 'e7', 'e8', 'b')).toBe(false);
    });
  });

  describe('isPremoveExecutable', () => {
    it('returns true for legal moves, promotions, and castling on the player turn', () => {
      expect(isPremoveExecutable(STARTING_FEN, { from: 'g1', to: 'f3' })).toBe(true);

      const promoFen = '8/4P2k/8/8/8/8/8/4K3 w - - 0 1';
      expect(
        isPremoveExecutable(promoFen, { from: 'e7', to: 'e8', promotion: 'q' }),
      ).toBe(true);
      expect(
        isPremoveExecutable(promoFen, { from: 'e7', to: 'e8', promotion: 'n' }),
      ).toBe(true);

      const castleFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
      expect(isPremoveExecutable(castleFen, { from: 'e1', to: 'g1' })).toBe(true);
      expect(isPremoveExecutable(castleFen, { from: 'e1', to: 'c1' })).toBe(true);
    });

    it('returns false for illegal premoves (blocked, wrong turn, in check, invalid FEN)', () => {
      // Blocked rook ray in starting position
      expect(isPremoveExecutable(STARTING_FEN, { from: 'a1', to: 'a5' })).toBe(false);

      // Wrong side to move
      expect(isPremoveExecutable(STARTING_FEN, { from: 'e7', to: 'e5' })).toBe(false);

      // King in check — premove that ignores check is illegal
      const inCheckFen = '4k3/8/8/8/8/8/4r3/R3K3 w - - 0 1';
      expect(isPremoveExecutable(inCheckFen, { from: 'a1', to: 'a8' })).toBe(false);
      // Capturing the checking rook is legal
      expect(isPremoveExecutable(inCheckFen, { from: 'e1', to: 'e2' })).toBe(true);

      // Invalid FEN
      expect(isPremoveExecutable('not-a-fen', { from: 'e2', to: 'e4' })).toBe(false);
    });
  });
});
