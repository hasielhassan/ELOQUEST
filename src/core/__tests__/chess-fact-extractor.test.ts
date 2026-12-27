import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  detectSacrificeMove,
  extractMoveFacts,
} from '../training/ChessFactExtractor';
import {
  narrateGameSummary,
  narrateMoveFacts,
  narrateWrongDrillMove,
} from '../training/CoachAdvisor';
import { createEmptyQualityCounts } from '../chess/MoveClassifier';

function playMove(fen: string, uci: string) {
  const chess = new Chess(fen);
  const mv = chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length === 5 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
  });
  if (!mv) throw new Error(`Illegal test move ${uci} on ${fen}`);
  return { san: mv.san, fenAfter: chess.fen() };
}

describe('ChessFactExtractor & Tier 0 MoveNarrator', () => {
  it('detects a knight royal fork (King + Rook) with exact target squares', () => {
    // White knight on b5 jumps to c7 forking Black King on e8 and Rook on a8
    const fenBefore = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 12';
    const { san, fenAfter } = playMove(fenBefore, 'b5c7');

    const facts = extractMoveFacts({
      fenBefore,
      fenAfter,
      playedUci: 'b5c7',
      playedSan: san,
      bestUci: 'b5c7',
      bestSan: san,
      evalBeforeCp: 450,
      evalAfterCp: 450,
      quality: 'best',
    });

    expect(facts.pieceMoved).toBe('n');
    expect(facts.isCheck).toBe(true);
    expect(facts.motifs).toContain('fork');
    const forkDetail = facts.motifDetails.find((d) => d.motif === 'fork');
    expect(forkDetail?.targetSquares).toEqual(expect.arrayContaining(['e8', 'a8']));

    const en = narrateMoveFacts(facts, 'en');
    const es = narrateMoveFacts(facts, 'es');
    expect(en.toLowerCase()).toContain('fork');
    expect(es.toLowerCase()).toContain('tenedor');
  });

  it('detects a bishop pin against the enemy king', () => {
    // After 1. e4 e5 2. Nf3 d6 3. d4 Nc6 4. Bb5 -> Bb5 pins Nc6 directly to Ke8 (d7 vacated)
    const fenBefore = 'r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4';
    const { san, fenAfter } = playMove(fenBefore, 'f1b5');

    const facts = extractMoveFacts({
      fenBefore,
      fenAfter,
      playedUci: 'f1b5',
      playedSan: san,
      bestUci: 'f1b5',
      bestSan: san,
      evalBeforeCp: 35,
      evalAfterCp: 35,
      quality: 'best',
    });

    expect(facts.motifs).toContain('pin');
    const pinDetail = facts.motifDetails.find((d) => d.motif === 'pin');
    expect(pinDetail?.targetSquares).toEqual(['c6', 'e8']);
    expect(facts.gamePhase).toBe('opening');
  });

  it('detects a rook skewer and discovered attack accurately', () => {
    // Skewer: White Rook a1 -> e1 checks Ke6 with Black Rook on e8 directly behind it
    const skewerFen = '4r3/8/4k3/8/8/8/8/R5K1 w - - 0 40';
    const skewerRes = playMove(skewerFen, 'a1e1');
    const skewerFacts = extractMoveFacts({
      fenBefore: skewerFen,
      fenAfter: skewerRes.fenAfter,
      playedUci: 'a1e1',
      playedSan: skewerRes.san,
      bestUci: 'a1e1',
      evalBeforeCp: 500,
      evalAfterCp: 500,
      quality: 'best',
    });
    expect(skewerFacts.motifs).toContain('skewer');
    expect(skewerFacts.gamePhase).toBe('endgame');

    // Discovered attack: White Rook on e1, White Bishop on e4 blocking e-file toward Black Queen on e8; White plays Bc6 uncovering Re1->Qe8
    const discFen = '4q1k1/5ppp/8/8/4B3/8/5PPP/4R1K1 w - - 0 25';
    const discRes = playMove(discFen, 'e4c6');
    const discFacts = extractMoveFacts({
      fenBefore: discFen,
      fenAfter: discRes.fenAfter,
      playedUci: 'e4c6',
      playedSan: discRes.san,
      bestUci: 'e4c6',
      evalBeforeCp: 700,
      evalAfterCp: 700,
      quality: 'best',
    });
    expect(discFacts.motifs).toContain('discoveredAttack');
  });

  it('detects hanging own piece on a blunder and missed hanging capture', () => {
    // White Queen moves from d1 to h5 where Black knight on f6 can capture it (undefended)
    const fenBefore = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 4 4';
    const { san, fenAfter } = playMove(fenBefore, 'd1h5');

    const facts = extractMoveFacts({
      fenBefore,
      fenAfter,
      playedUci: 'd1h5',
      playedSan: san,
      bestUci: 'g1f3',
      bestSan: 'Nf3',
      evalBeforeCp: 30,
      evalAfterCp: -780,
      quality: 'blunder',
    });

    expect(facts.hangingOwnSquares).toContain('h5');
    expect(facts.motifs).toContain('hangingPiece');

    const en = narrateMoveFacts(facts, 'en');
    const es = narrateMoveFacts(facts, 'es');
    expect(en).toContain('h5');
    expect(es).toContain('h5');
  });

  it('detects castling (kingside and queenside) and kingSafety motif', () => {
    const castleFen = 'r3k2r/ppppqppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPPQPPP/R3K2R w KQkq - 6 6';
    const ks = playMove(castleFen, 'e1g1');
    const ksFacts = extractMoveFacts({
      fenBefore: castleFen,
      fenAfter: ks.fenAfter,
      playedUci: 'e1g1',
      playedSan: ks.san,
      bestUci: 'e1g1',
      evalBeforeCp: 20,
      evalAfterCp: 25,
      quality: 'best',
    });
    expect(ksFacts.castling).toBe('kingside');
    expect(ksFacts.motifs).toContain('kingSafety');

    const qs = playMove(castleFen, 'e1c1');
    const qsFacts = extractMoveFacts({
      fenBefore: castleFen,
      fenAfter: qs.fenAfter,
      playedUci: 'e1c1',
      playedSan: qs.san,
      bestUci: 'e1c1',
      evalBeforeCp: 20,
      evalAfterCp: 10,
      quality: 'good',
    });
    expect(qsFacts.castling).toBe('queenside');
    expect(qsFacts.motifs).toContain('kingSafety');
  });

  it('detects back-rank checkmate and mate threats', () => {
    const mateFen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30';
    const { san, fenAfter } = playMove(mateFen, 'd1d8');

    const facts = extractMoveFacts({
      fenBefore: mateFen,
      fenAfter,
      playedUci: 'd1d8',
      playedSan: san,
      bestUci: 'd1d8',
      evalBeforeCp: 9990,
      evalAfterCp: 9990,
      quality: 'best',
    });

    expect(facts.isCheckmate).toBe(true);
    expect(facts.motifs).toContain('mateThreat');
    expect(facts.motifs).toContain('backRank');
  });

  it('distinguishes genuine sacrifice from routine recapture', () => {
    // Greek Gift sacrifice: Bxh7+ on undefended h7 defended only by Black King
    const greekGiftFen = 'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2NBPN2/PPP2PPP/R2Q1RK1 w - - 0 9';
    // Move black knight off f6 so h7 is only defended by King, and Bxh7+ is genuine sacrifice
    const cleanGreekGift = 'r1bq1rk1/pppn1ppp/4p3/3p4/3P4/2NBPN2/PPP2PPP/R2Q1RK1 w - - 0 9';
    expect(detectSacrificeMove(cleanGreekGift, 'd3h7', 220)).toBe(true);
    expect(detectSacrificeMove(greekGiftFen, 'd3h7', -300)).toBe(false); // unsound eval

    // Routine equal recapture Qxd5 taking Black Queen on d5 is NOT a sacrifice
    const recapFen = 'r1b1kbnr/ppp2ppp/2n5/3q4/8/8/PPP2PPP/RNBQKBNR w KQkq - 0 5';
    expect(detectSacrificeMove(recapFen, 'd1d5', 50)).toBe(false);
  });

  it('generates grounded bilingual game summary and wrong-drill explanations', () => {
    const counts = createEmptyQualityCounts();
    counts.book = 4;
    counts.brilliant = 1;
    counts.blunder = 1;

    const summaryEn = narrateGameSummary(
      {
        opening: {
          eco: 'B90',
          name: 'Sicilian Defense: Najdorf Variation',
          nameEs: 'Defensa Siciliana: Variante Najdorf',
          matchedPlies: 10,
        },
        caps: {
          whiteAccuracy: 88,
          blackAccuracy: 74,
          overallAccuracy: 81,
          counts,
          whiteCounts: counts,
          blackCounts: createEmptyQualityCounts(),
        },
        turningPoints: [14, 22],
        totalPlies: 40,
      },
      'en',
    );
    expect(summaryEn).toContain('88%');
    expect(summaryEn).toContain('B90');
    expect(summaryEn).not.toContain('—');

    const drillEs = narrateWrongDrillMove(
      {
        fenBefore: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30',
        playedUci: 'd1d2',
        playedSan: 'Rd2',
        expectedUci: 'd1d8',
        expectedSan: 'Rd8#',
        revealSolution: false,
      },
      'es',
    );
    expect(drillEs.length).toBeGreaterThan(20);
    expect(drillEs).not.toContain('Rd8#'); // should hint without revealing when revealSolution is false
  });
});
