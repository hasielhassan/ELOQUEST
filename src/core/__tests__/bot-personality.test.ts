import { Chess } from 'chess.js';
import { describe, expect, it, vi } from 'vitest';
import {
  computeBotThinkDelayMs,
  engineLinesToCandidates,
  filterCandidatesByElo,
  scoreCandidateForBot,
  selectBotPersonalityMove,
  type EngineCandidateLine,
} from '../engine/BotPersonalityEngine';
import {
  BOT_TIERS,
  getBotById,
  getBotsByTier,
  HISTORICAL_BOT_PACK,
  HISTORICAL_BOTS,
  pickBotDialogue,
} from '../../data/bots/historicalBots';
import {
  BOT_OPENING_BOOK_IDS,
  BOT_OPENING_BOOKS,
  lookupBotBookMove,
  MAX_BOT_BOOK_PLIES,
} from '../../data/bots/openingBooks';
import type { EngineLine } from '../storage/types';

describe('Historical Personality Bots catalog', () => {
  it('contains all 20 historical figures across 4 tiers with complete EN/ES copy and valid style bounds', () => {
    expect(HISTORICAL_BOTS).toHaveLength(20);
    expect(HISTORICAL_BOT_PACK.manifest.botCount).toBe(20);
    expect(HISTORICAL_BOT_PACK.bots).toHaveLength(20);
    expect(BOT_TIERS).toHaveLength(4);

    expect(getBotsByTier('salon')).toHaveLength(5);
    expect(getBotsByTier('club')).toHaveLength(6);
    expect(getBotsByTier('strategist')).toHaveLength(5);
    expect(getBotsByTier('master')).toHaveLength(4);

    const seenIds = new Set<string>();
    for (const bot of HISTORICAL_BOTS) {
      expect(seenIds.has(bot.id), `Duplicate bot id: ${bot.id}`).toBe(false);
      seenIds.add(bot.id);

      expect(getBotById(bot.id)).toBe(bot);
      expect(bot.packId).toBe(HISTORICAL_BOT_PACK.manifest.id);
      expect(bot.estimatedElo).toBeGreaterThanOrEqual(1000);
      expect(bot.estimatedElo).toBeLessThanOrEqual(2500);
      expect(bot.eloRange[0]).toBeLessThan(bot.eloRange[1]);
      expect(bot.initials.length).toBeGreaterThanOrEqual(2);
      expect(bot.initials.length).toBeLessThanOrEqual(3);
      expect(BOT_OPENING_BOOKS[bot.openingBookId]).toBeDefined();
      expect(bot.era).not.toContain('—');

      // Style calibration bounds
      expect(bot.style.searchDepth).toBeGreaterThanOrEqual(6);
      expect(bot.style.searchDepth).toBeLessThanOrEqual(10);
      expect(bot.style.multiPV).toBeGreaterThanOrEqual(4);
      expect(bot.style.multiPV).toBeLessThanOrEqual(10);
      expect(bot.style.targetAcpl).toBeGreaterThan(0);
      expect(bot.style.maxBlunderCp).toBeGreaterThanOrEqual(bot.style.targetAcpl);
      expect(bot.style.blunderRate).toBeGreaterThanOrEqual(0);
      expect(bot.style.blunderRate).toBeLessThanOrEqual(0.5);
      expect(bot.style.softmaxTemp).toBeGreaterThan(0);

      // Trait bounds [-1, +1]
      for (const [traitKey, val] of Object.entries(bot.style.traits)) {
        expect(val, `${bot.id}.${traitKey} out of [-1, 1]`).toBeGreaterThanOrEqual(-1);
        expect(val, `${bot.id}.${traitKey} out of [-1, 1]`).toBeLessThanOrEqual(1);
      }

      // Timing cadence ordering
      const { book, recapture, normal, complex } = bot.style.timingMs;
      expect(book).toBeGreaterThan(0);
      expect(book).toBeLessThanOrEqual(recapture);
      expect(recapture).toBeLessThan(normal);
      expect(normal).toBeLessThan(complex);

      // Complete EN + ES copy parity & style compliance (no em dashes)
      for (const locale of ['en', 'es'] as const) {
        const copy = bot.copy[locale];
        expect(copy.tagline.trim().length).toBeGreaterThan(0);
        expect(copy.bio.trim().length).toBeGreaterThan(20);
        expect(copy.tagline).not.toContain('—');
        expect(copy.bio).not.toContain('—');

        const lineGroups = [
          copy.openingLines,
          copy.blunderLines,
          copy.brilliantLines,
          copy.winLines,
          copy.lossLines,
        ];
        for (const group of lineGroups) {
          expect(group.length).toBeGreaterThanOrEqual(2);
          for (const line of group) {
            expect(line.trim().length).toBeGreaterThan(0);
            expect(line).not.toContain('—');
          }
        }
      }
    }

    // Specific iconic bot invariants
    const ray = getBotById('ray-charles');
    expect(ray?.supportsBlindfold).toBe(true);
    expect(ray?.estimatedElo).toBe(1700);

    const napoleon = getBotById('napoleon-bonaparte');
    expect(napoleon?.style.traits.aggression).toBeGreaterThanOrEqual(0.9);
    expect(napoleon?.estimatedElo).toBe(1350);

    const duchamp = getBotById('marcel-duchamp');
    expect(duchamp?.estimatedElo).toBe(2430);
    expect(duchamp?.tier).toBe('master');
    expect(duchamp?.style.traits.endgamePrecision).toBeGreaterThanOrEqual(0.9);

    // Dialogue selector works in both locales
    expect(pickBotDialogue(duchamp!, 'opening', 'en', () => 0).length).toBeGreaterThan(0);
    expect(pickBotDialogue(duchamp!, 'win', 'es', () => 0.99).length).toBeGreaterThan(0);
  });
});

describe('Bot opening books', () => {
  it('validates every line in every opening book is 100% FIDE-legal on chess.js', () => {
    expect(BOT_OPENING_BOOK_IDS.length).toBeGreaterThanOrEqual(7);

    for (const bookId of BOT_OPENING_BOOK_IDS) {
      const book = BOT_OPENING_BOOKS[bookId];
      expect(book.lines.length).toBeGreaterThanOrEqual(8);

      for (const line of book.lines) {
        expect(line.weight).toBeGreaterThan(0);
        expect(line.moves.length).toBeGreaterThanOrEqual(6);

        const chess = new Chess();
        for (const san of line.moves) {
          const played = chess.move(san);
          expect(
            played,
            `Illegal SAN "${san}" in book "${bookId}" line "${line.name}"`,
          ).not.toBeNull();
        }
      }
    }
  });

  it('returns legal weighted opening moves and respects the 12-ply book cap', () => {
    const startFen = new Chess().fen();

    // Romantic book as White always opens with 1. e4
    const napoleonMove = lookupBotBookMove('romantic-attack', startFen, [], () => 0.35);
    expect(napoleonMove).toBe('e2e4');

    // Transposition check: after 1. d4 Nf6 2. c4 g6 -> romantic-attack as Black plays ...Bg7 or ...c5
    const chess = new Chess();
    chess.move('d4');
    chess.move('Nf6');
    chess.move('c4');
    chess.move('g6');
    chess.move('Nc3');
    const blackReply = lookupBotBookMove(
      'romantic-attack',
      chess.fen(),
      ['d2d4', 'g8f6', 'c2c4', 'g7g6', 'b1c3'],
      () => 0.1,
    );
    expect(blackReply).toBe('f8g7');

    // Past 12 plies -> always out of book
    const longHistory = Array.from({ length: MAX_BOT_BOOK_PLIES + 1 }, () => 'e2e4');
    expect(lookupBotBookMove('romantic-attack', startFen, longHistory)).toBeNull();
  });
});

describe('BotPersonalityEngine scoring, filtering, and pacing', () => {
  it('scores checking/attacking candidates higher for aggressive Napoleon than positional Duchamp', () => {
    const napoleon = getBotById('napoleon-bonaparte')!;
    const duchamp = getBotById('marcel-duchamp')!;

    // Sharp open middlegame position (White to move):
    // - f1c4 / e1g1: quiet developing / castling move
    // - d1h5 (checking/attacking f7/king ring) or b5+ check
    // Position after 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5:
    // White has 6. Bb5+ (c4b5 check!) vs 6. d3 (d2d3 quiet center support)
    const chess = new Chess();
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5']) {
      chess.move(san);
    }
    const fen = chess.fen();

    const checkingCandidate: EngineCandidateLine = { uci: 'c4b5', cp: 35 };
    const quietCandidate: EngineCandidateLine = { uci: 'd2d3', cp: 40 };

    const napoleonCheck = scoreCandidateForBot(fen, checkingCandidate, 40, napoleon);
    const duchampCheck = scoreCandidateForBot(fen, checkingCandidate, 40, duchamp);

    const napoleonQuiet = scoreCandidateForBot(fen, quietCandidate, 40, napoleon);
    const duchampQuiet = scoreCandidateForBot(fen, quietCandidate, 40, duchamp);

    expect(napoleonCheck.features.isCheck).toBe(true);
    expect(napoleonCheck.totalScore).toBeGreaterThan(duchampCheck.totalScore);
    expect(napoleonCheck.totalScore).toBeGreaterThan(napoleonQuiet.totalScore);
    expect(duchampQuiet.totalScore).toBeGreaterThan(duchampCheck.totalScore);
  });

  it('prevents high-Elo bots from playing blunders while allowing lower-Elo inaccuracies', () => {
    const duchamp = getBotById('marcel-duchamp')!;
    const marie = getBotById('marie-antoinette')!;

    // Position after 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5
    const chess = new Chess();
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']) {
      chess.move(san);
    }
    const fen = chess.fen();

    const candidates: EngineCandidateLine[] = [
      { uci: 'e1g1', cp: 30 },   // Best (0 cp loss)
      { uci: 'c2c3', cp: 15 },   // Slight inaccuracy (15 cp loss)
      { uci: 'b2b4', cp: -140 }, // Real inaccuracy/mistake (170 cp loss)
      { uci: 'd1e2', cp: -260 }, // Heavy mistake (290 cp loss)
      { uci: 'c4f7', cp: -450 }, // Blunder (480 cp loss)
    ];

    // Even when rng() = 0 (triggers blunder roll), Duchamp (2430, maxBlunderCp=35) excludes >=170cp mistakes
    const duchampPool = filterCandidatesByElo(fen, candidates, duchamp, () => 0);
    expect(duchampPool.map((c) => c.uci)).toEqual(['e1g1', 'c2c3']);

    // Marie Antoinette (1100, targetAcpl=115, maxBlunderCp=320) allows realistic 170cp & 290cp inaccuracies
    const mariePool = filterCandidatesByElo(fen, candidates, marie, () => 0);
    expect(mariePool.map((c) => c.uci)).toContain('b2b4');
    expect(mariePool.map((c) => c.uci)).toContain('d1e2');
    expect(mariePool.map((c) => c.uci)).not.toContain('c4f7'); // > maxBlunderCp (320)
  });

  it('guards against obvious 1-ply hanging-piece blunders above 1200 Elo', () => {
    const churchill = getBotById('winston-churchill')!; // 1300 Elo, maxBlunderCp=240
    // Position after 1. e4 e5 2. Nf3 Nc6: moving Queen to g4 or f3 is fine,
    // while moving Queen to h5? No, f6 is defended by pawn g7! Let's use Qd1-d4 (attacked by e5 pawn & Nc6!)
    const chess = new Chess();
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'd3', 'd6']) {
      chess.move(san);
    }
    const fen = chess.fen();
    // Moving Knight f3 -> g5 is fine, while moving Knight f3 -> e5 (attacked by d6 pawn & Nc6, hanging piece!)
    const candidates: EngineCandidateLine[] = [
      { uci: 'f1e2', cp: 25 },
      { uci: 'f3e5', cp: -205 }, // 230 cp loss (within Churchill's 240 maxBlunderCp) but hangs Knight to pawn d6!
      { uci: 'b1c3', cp: 10 },
    ];

    const pool = filterCandidatesByElo(fen, candidates, churchill, () => 0);
    expect(pool.map((c) => c.uci)).not.toContain('f3e5');
    expect(pool.map((c) => c.uci)).toEqual(['f1e2', 'b1c3']);
  });

  it('converts White-perspective Stockfish lines to side-to-move perspective accurately', () => {
    const lines: EngineLine[] = [
      { multipv: 1, depth: 10, score: { type: 'cp', value: -120 }, pv: ['e7e5', 'g1f3'] },
      { multipv: 2, depth: 10, score: { type: 'mate', value: -2 }, pv: ['d8h4', 'g2g3'] },
    ];

    const forBlack = engineLinesToCandidates(lines, 'b');
    // For Black, White score -mate 2 means Black mates in 2 (+9960 cp) -> ranked #1!
    expect(forBlack[0].uci).toBe('d8h4');
    expect(forBlack[0].mate).toBe(2);
    expect(forBlack[0].cp).toBeGreaterThan(9000);
    expect(forBlack[1].uci).toBe('e7e5');
    expect(forBlack[1].cp).toBe(120);
  });

  it('computes realistic pacing delays honoring book < recapture < normal < complex', () => {
    for (const bot of HISTORICAL_BOTS) {
      const bookMs = computeBotThinkDelayMs(bot, {
        fromBook: true,
        isRecapture: false,
        candidateSpreadCp: 0,
        rng: () => 0.5,
      });
      const recaptureMs = computeBotThinkDelayMs(bot, {
        fromBook: false,
        isRecapture: true,
        candidateSpreadCp: 10,
        rng: () => 0.5,
      });
      const normalMs = computeBotThinkDelayMs(bot, {
        fromBook: false,
        isRecapture: false,
        candidateSpreadCp: 20,
        rng: () => 0.5,
      });
      const complexMs = computeBotThinkDelayMs(bot, {
        fromBook: false,
        isRecapture: false,
        candidateSpreadCp: 180,
        rng: () => 0.5,
      });

      expect(bookMs).toBeLessThanOrEqual(recaptureMs);
      expect(recaptureMs).toBeLessThan(normalMs);
      expect(normalMs).toBeLessThan(complexMs);
      expect(bookMs).toBeGreaterThanOrEqual(180);
    }
  });

  it('selectBotPersonalityMove uses book in opening and evaluator + externalPrior out of book', async () => {
    const napoleon = getBotById('napoleon-bonaparte')!;
    const evalSpy = vi.fn(async () => [] as EngineCandidateLine[]);

    // Opening position -> book hit without calling engine evaluator
    const openingRes = await selectBotPersonalityMove(new Chess().fen(), napoleon, {
      uciHistory: [],
      evaluateCandidates: evalSpy,
      rng: () => 0.25,
    });
    expect(openingRes.source).toBe('book');
    expect(openingRes.uci).toBe('e2e4');
    expect(openingRes.san).toBe('e4');
    expect(evalSpy).not.toHaveBeenCalled();

    // Out-of-book middlegame -> calls evaluator with clamped depth/multiPV & applies external prior
    const midFen = 'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 3 9';
    const duchamp = getBotById('marcel-duchamp')!;
    const mockEvaluator = vi.fn(
      async (_fen: string, depth: number, multiPV: number): Promise<EngineCandidateLine[]> => {
        expect(depth).toBe(10);
        expect(multiPV).toBe(4);
        return [
          { uci: 'e1c1', cp: 45 },
          { uci: 'f1c4', cp: 44 },
          { uci: 'g2g4', cp: 42 },
          { uci: 'h2h3', cp: -180 },
        ];
      },
    );

    const priorSpy = vi.fn(async () => ({
      f1c4: 0.82,
      e1c1: 0.05,
      g2g4: 0.02,
    }));

    const midRes = await selectBotPersonalityMove(midFen, duchamp, {
      uciHistory: Array.from({ length: 16 }, () => 'e2e4'),
      evaluateCandidates: mockEvaluator,
      externalPrior: priorSpy,
      rng: () => 0.5,
    });

    expect(mockEvaluator).toHaveBeenCalledTimes(1);
    expect(priorSpy).toHaveBeenCalledTimes(1);
    expect(midRes.source).toBe('engine');
    expect(midRes.uci).toBe('f1c4');
    expect(midRes.san).toBe('Bc4');
    // Blunder h2h3 (-180) must be filtered out for Duchamp
    expect(midRes.scoredCandidates.map((c) => c.uci)).not.toContain('h2h3');
  });
});
