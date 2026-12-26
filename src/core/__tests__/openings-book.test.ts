import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { OPENINGS_CATALOG } from '../../data/openings';
import {
  countBookPrefixPlies,
  getOpeningsIndex,
  identifyOpeningFromMoves,
  isBookPosition,
  normalizeFenKey,
  zobristKeyHex,
} from '../chess/OpeningsBook';

describe('OpeningsBook & ECO catalog', () => {
  it('validates every catalog line is FIDE-legal with bilingual EN/ES names and ECO codes', () => {
    expect(OPENINGS_CATALOG.length).toBeGreaterThanOrEqual(180);

    for (const entry of OPENINGS_CATALOG) {
      expect(entry.eco).toMatch(/^[A-E]\d{2}$/);
      expect(entry.name.trim().length).toBeGreaterThan(0);
      expect(entry.nameEs.trim().length).toBeGreaterThan(0);
      expect(entry.moves.length).toBeGreaterThan(0);

      const chess = new Chess();
      for (const san of entry.moves) {
        const res = chess.move(san);
        expect(res, `Illegal SAN "${san}" in ${entry.eco} ${entry.name}`).not.toBeNull();
      }
    }

    const index = getOpeningsIndex();
    expect(index.entries.length).toBe(OPENINGS_CATALOG.length);
  });

  it('identifies Sicilian, Ruy Lopez, Queen\'s Gambit, French, Caro-Kann, and Italian lines', () => {
    const sicilianNajdorf = identifyOpeningFromMoves([
      'e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6',
    ]);
    expect(sicilianNajdorf?.eco).toBe('B90');
    expect(sicilianNajdorf?.name).toContain('Najdorf');
    expect(sicilianNajdorf?.matchedPlies).toBe(10);

    const ruyLopez = identifyOpeningFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4']);
    expect(ruyLopez?.eco).toBe('C70');
    expect(ruyLopez?.name).toContain('Ruy Lopez');

    const queensGambit = identifyOpeningFromMoves(['d4', 'd5', 'c4', 'e6']);
    expect(queensGambit?.eco).toBe('D30');
    expect(queensGambit?.name).toContain('Queen\'s Gambit Declined');

    const french = identifyOpeningFromMoves(['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4']);
    expect(french?.eco).toBe('C15');
    expect(french?.name).toContain('French Defense');

    const caroKann = identifyOpeningFromMoves(['e4', 'c6', 'd4', 'd5', 'e5']);
    expect(caroKann?.eco).toBe('B12');
    expect(caroKann?.name).toContain('Caro-Kann');

    // Also supports UCI move arrays
    const italianUci = identifyOpeningFromMoves(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5']);
    expect(italianUci?.eco).toBe('C50');
    expect(italianUci?.name).toContain('Italian');
    expect(italianUci?.nameEs).toContain('Italiana');
  });

  it('computes transposition-invariant normalized FEN keys and 64-bit Zobrist hex hashes', () => {
    // King's Indian Defense reached by two different move orders:
    // Order A: 1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6
    // Order B: 1. c4 Nf6 2. Nc3 g6 3. d4 Bg7 4. e4 d6
    const a = new Chess();
    for (const m of ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6']) a.move(m);

    const b = new Chess();
    for (const m of ['c4', 'Nf6', 'Nc3', 'g6', 'd4', 'Bg7', 'e4', 'd6']) b.move(m);

    expect(normalizeFenKey(a.fen())).toBe(normalizeFenKey(b.fen()));
    const hashA = zobristKeyHex(a.fen());
    const hashB = zobristKeyHex(b.fen());
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{16}$/);

    // Transposed move order still identifies E70 King's Indian Defense
    const transposed = identifyOpeningFromMoves([
      'c4', 'Nf6', 'Nc3', 'g6', 'd4', 'Bg7', 'e4', 'd6',
    ]);
    expect(transposed?.eco).toBe('E70');
    expect(transposed?.name).toContain('King\'s Indian');
  });

  it('tracks book positions and contiguous book prefixes accurately', () => {
    const chess = new Chess();
    const fens: string[] = [];
    for (const m of ['e4', 'c5', 'Nf3', 'd6', 'h4']) {
      chess.move(m);
      fens.push(chess.fen());
    }

    expect(isBookPosition(fens[0])).toBe(true);
    expect(isBookPosition(fens[3])).toBe(true);
    expect(isBookPosition(fens[4])).toBe(false);
    expect(countBookPrefixPlies(fens)).toBe(4);
  });
});
