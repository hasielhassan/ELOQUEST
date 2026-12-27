import { describe, expect, it } from 'vitest';
import { STARTING_FEN } from '../chess/ChessRules';
import {
  applyFogOfWarMove,
  computeFogVisibleSquares,
  EMPTY_FOG_BOARD_PLACEMENT,
  getFogLegalMoves,
  redactFenForFogOfWar,
  redactFenForFogSpectator,
} from '../chess/FogOfWar';

describe('Fog of War (Dark Chess) Visibility & Server-Side Redaction', () => {
  it('computes starting-position visibility for White and Black without revealing enemy ranks', () => {
    const whiteVis = computeFogVisibleSquares(STARTING_FEN, 'w');
    // Own pieces on ranks 1-2 + pawn forward 1 & 2 (ranks 3-4)
    expect(whiteVis.has('e1')).toBe(true);
    expect(whiteVis.has('e2')).toBe(true);
    expect(whiteVis.has('e3')).toBe(true);
    expect(whiteVis.has('e4')).toBe(true);
    expect(whiteVis.has('c3')).toBe(true);
    expect(whiteVis.has('h4')).toBe(true);
    // Cannot see ranks 5-8 or any Black pieces
    expect(whiteVis.has('e5')).toBe(false);
    expect(whiteVis.has('e7')).toBe(false);
    expect(whiteVis.has('e8')).toBe(false);
    expect(whiteVis.has('a8')).toBe(false);

    const blackVis = computeFogVisibleSquares(STARTING_FEN, 'b');
    expect(blackVis.has('e8')).toBe(true);
    expect(blackVis.has('e7')).toBe(true);
    expect(blackVis.has('e6')).toBe(true);
    expect(blackVis.has('e5')).toBe(true);
    expect(blackVis.has('e4')).toBe(false);
    expect(blackVis.has('e2')).toBe(false);
    expect(blackVis.has('e1')).toBe(false);
  });

  it('traces sliding rays up to the first blocker inclusive and respects pawn blockage vs diagonal captures', () => {
    // White rook on a1, enemy knight on a5, enemy rook on a8;
    // White pawn on e4 blocked directly ahead by enemy pawn on e5, enemy bishop on d5.
    const fen = 'r3k3/8/8/n2bp3/4P3/8/8/R3K3 w - - 0 1';
    const visible = computeFogVisibleSquares(fen, 'w');

    // Rook ray a1 -> a5 stops at a5 (inclusive), cannot see a6..a8
    expect(visible.has('a1')).toBe(true);
    expect(visible.has('a2')).toBe(true);
    expect(visible.has('a4')).toBe(true);
    expect(visible.has('a5')).toBe(true);
    expect(visible.has('a6')).toBe(false);
    expect(visible.has('a8')).toBe(false);

    // Pawn on e4 is blocked on e5 (cannot move forward to e5), so e5 is NOT visible,
    // while diagonal capture square d5 IS visible
    expect(visible.has('e4')).toBe(true);
    expect(visible.has('e5')).toBe(false);
    expect(visible.has('d5')).toBe(true);
    expect(visible.has('f5')).toBe(true);

    // King on e1 sees adjacent 1-square ring
    expect(visible.has('d1')).toBe(true);
    expect(visible.has('d2')).toBe(true);
    expect(visible.has('e2')).toBe(true);
    expect(visible.has('f2')).toBe(true);
    expect(visible.has('f1')).toBe(true);
    expect(visible.has('e8')).toBe(false);
  });

  it('completely strips hidden enemy pieces, enemy castling rights, and hidden en passant from redacted FEN', () => {
    // Starting position redacted for White must contain ZERO black pieces (lowercase letters)
    const whiteStartRedacted = redactFenForFogOfWar(STARTING_FEN, 'w');
    const [placementW, turnW, castlingW, epW] = whiteStartRedacted.split(' ');
    expect(placementW).toBe('8/8/8/8/8/8/PPPPPPPP/RNBQKBNR');
    expect(/[pnbrqk]/.test(placementW)).toBe(false);
    expect(turnW).toBe('w');
    expect(castlingW).toBe('KQ'); // Black castling rights kq stripped
    expect(epW).toBe('-');

    // Starting position redacted for Black must contain ZERO white pieces (uppercase letters)
    const blackStartRedacted = redactFenForFogOfWar(STARTING_FEN, 'b');
    const [placementB, , castlingB] = blackStartRedacted.split(' ');
    expect(placementB).toBe('rnbqkbnr/pppppppp/8/8/8/8/8/8');
    expect(/[PNBRQK]/.test(placementB)).toBe(false);
    expect(castlingB).toBe('kq');

    // Position with one visible enemy piece (d5) and two hidden enemy pieces (a8, e8) + hidden ep (h6)
    const midFen = 'r3k3/8/8/3b3p/4P3/8/8/4K3 w kq h6 0 10';
    const redacted = redactFenForFogOfWar(midFen, 'w');
    const [midPlacement, , midCastling, midEp] = redacted.split(' ');
    expect(midPlacement).toBe('8/8/8/3b4/4P3/8/8/4K3');
    expect(midPlacement).not.toContain('r');
    expect(midPlacement).not.toContain('k');
    expect(midPlacement).not.toContain('p');
    expect(midCastling).toBe('-');
    expect(midEp).toBe('-'); // h6 is not visible to White

    // Spectator redaction hides ALL pieces on the board
    const spectatorFen = redactFenForFogSpectator(midFen);
    expect(spectatorFen.startsWith(`${EMPTY_FOG_BOARD_PLACEMENT} w - -`)).toBe(true);
  });

  it('supports Dark Chess moves including moving into check and immediate victory on king capture', () => {
    // White queen on d7 can directly capture the Black king on e8
    const kingCaptureFen = '4k3/3Q4/8/8/8/8/8/4K3 w - - 0 25';
    const winRes = applyFogOfWarMove(kingCaptureFen, 'd7e8');
    expect(winRes.valid).toBe(true);
    expect(winRes.capturedKing).toBe(true);
    expect(winRes.winner).toBe('w');
    expect(winRes.san).toBe('Qxe8');
    expect(winRes.nextFen).toBe('4Q3/8/8/8/8/8/8/4K3 b - - 0 25');

    // Further moves after a king has been captured are rejected
    const afterWin = applyFogOfWarMove(winRes.nextFen!, 'e1e2');
    expect(afterWin.valid).toBe(false);

    // Moving king into an attacked square (pseudo-legal) is permitted in Fog of War
    const intoCheckFen = '3rk3/8/8/8/8/8/8/4K3 w - - 0 15';
    const intoCheck = applyFogOfWarMove(intoCheckFen, 'e1d1');
    expect(intoCheck.valid).toBe(true);
    expect(intoCheck.capturedKing).toBe(false);
    expect(intoCheck.san).toBe('Kd1');

    // Black rook can then capture the exposed White king on d1
    const blackWin = applyFogOfWarMove(intoCheck.nextFen!, 'd8d1');
    expect(blackWin.valid).toBe(true);
    expect(blackWin.capturedKing).toBe(true);
    expect(blackWin.winner).toBe('b');
    expect(blackWin.san).toBe('Rxd1');
  });

  it('handles en passant, castling, promotion, and rejects illegal moves cleanly', () => {
    // En passant capture
    const epFen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 12';
    const epVis = computeFogVisibleSquares(epFen, 'w');
    expect(epVis.has('d6')).toBe(true);
    expect(epVis.has('d5')).toBe(true);
    const epMove = applyFogOfWarMove(epFen, 'e5d6');
    expect(epMove.valid).toBe(true);
    expect(epMove.san).toBe('exd6');
    expect(epMove.nextFen).toBe('4k3/8/3P4/8/8/8/8/4K3 b - - 0 12');

    // Kingside castling
    const castleFen = '4k3/8/8/8/8/8/8/4K2R w K - 0 10';
    const castleMove = applyFogOfWarMove(castleFen, 'e1g1');
    expect(castleMove.valid).toBe(true);
    expect(castleMove.san).toBe('O-O');
    expect(castleMove.nextFen).toBe('4k3/8/8/8/8/8/8/5RK1 b - - 1 10');

    // Pawn promotion
    const promoFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 30';
    const promoMove = applyFogOfWarMove(promoFen, 'a7a8n');
    expect(promoMove.valid).toBe(true);
    expect(promoMove.san).toBe('a8=N');
    expect(promoMove.nextFen).toBe('N3k3/8/8/8/8/8/8/4K3 b - - 0 30');

    // Legal move listing and illegal move rejection
    const knightMoves = getFogLegalMoves(STARTING_FEN, 'g1');
    expect(knightMoves.map((m) => m.uci).sort()).toEqual(['g1f3', 'g1h3']);
    expect(applyFogOfWarMove(STARTING_FEN, 'e2e5').valid).toBe(false);
    expect(applyFogOfWarMove(STARTING_FEN, 'e7e5').valid).toBe(false);
    expect(applyFogOfWarMove(STARTING_FEN, 'not-a-move').valid).toBe(false);
  });
});
