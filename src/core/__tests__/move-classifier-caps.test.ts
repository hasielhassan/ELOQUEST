import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  computeAverageAccuracy,
  computeCapsGameAccuracy,
  type CapsMoveAnalysisInput,
} from '../chess/MoveClassifier';
import { reviewPgnGame, type BatchEvaluatorLike } from '../training/GameReviewService';
import { StockfishPool, type EngineAnalysis } from '../engine/StockfishPool';
import { clampEngineMultiPV } from '../engine/StockfishService';

describe('MoveClassifier 9-tier & CAPS accuracy', () => {
  it('classifies Book moves with 100% accuracy and zero loss', () => {
    const book = classifyMove({
      moverColor: 'w',
      playedUci: 'e2e4',
      bestUci: 'e2e4',
      scoreBeforeWhite: { type: 'cp', value: 20 },
      scoreAfterWhite: { type: 'cp', value: 25 },
      isBook: true,
    });
    expect(book.quality).toBe('book');
    expect(book.accuracy).toBe(100);
    expect(book.cpLoss).toBe(0);
  });

  it('awards Brilliant only for top engine move + genuine sacrifice (not routine captures/checks)', () => {
    const genuineBrilliant = classifyMove({
      moverColor: 'w',
      playedUci: 'd3h7',
      bestUci: 'd3h7',
      scoreBeforeWhite: { type: 'cp', value: 240 },
      scoreAfterWhite: { type: 'cp', value: 240 },
      isSacrifice: true,
    });
    expect(genuineBrilliant.quality).toBe('brilliant');
    expect(genuineBrilliant.symbol).toBe('!!');

    // Routine recapture or check explicitly flagged isSacrifice: false must NOT get Brilliant
    const routineCheck = classifyMove({
      moverColor: 'w',
      playedUci: 'f1b5',
      bestUci: 'f1b5',
      scoreBeforeWhite: { type: 'cp', value: 120 },
      scoreAfterWhite: { type: 'cp', value: 120 },
      isSacrifice: false,
      isTacticalStrike: true,
    });
    expect(routineCheck.quality).toBe('best');
  });

  it('awards Great when playing the only good move with PV1-PV2 gap >= 150 cp or >= 15% win%', () => {
    // White's best move keeps +180 cp, second best drops to -20 cp (gap = 200 cp)
    const greatWhite = classifyMove({
      moverColor: 'w',
      playedUci: 'f3e5',
      bestUci: 'f3e5',
      scoreBeforeWhite: { type: 'cp', value: 180 },
      scoreAfterWhite: { type: 'cp', value: 180 },
      secondBestCp: -20,
    });
    expect(greatWhite.quality).toBe('great');
    expect(greatWhite.symbol).toBe('!');

    // Black's best move keeps -220 cp (good for Black), second best is +10 cp (gap = 230 cp)
    const greatBlack = classifyMove({
      moverColor: 'b',
      playedUci: 'd8h4',
      bestUci: 'd8h4',
      scoreBeforeWhite: { type: 'cp', value: -220 },
      scoreAfterWhite: { type: 'cp', value: -220 },
      secondBestCp: 10,
    });
    expect(greatBlack.quality).toBe('great');
  });

  it('awards Miss when missing a winning tactical opportunity while staying non-losing', () => {
    // White had +450 cp (winning), played a quiet move dropping to +20 cp (still equal/non-losing)
    const missedWin = classifyMove({
      moverColor: 'w',
      playedUci: 'h2h3',
      bestUci: 'f3g5',
      scoreBeforeWhite: { type: 'cp', value: 450 },
      scoreAfterWhite: { type: 'cp', value: 20 },
    });
    expect(missedWin.quality).toBe('miss');
    expect(missedWin.symbol).toBe('×');

    // Dropping from +50 cp to -450 cp is a Blunder, not a Miss
    const blunder = classifyMove({
      moverColor: 'w',
      playedUci: 'f2f3',
      bestUci: 'g1f3',
      scoreBeforeWhite: { type: 'cp', value: 50 },
      scoreAfterWhite: { type: 'cp', value: -450 },
    });
    expect(blunder.quality).toBe('blunder');
  });

  it('computes volatility-weighted CAPS accuracy penalizing sharp blunders more than flat mean', () => {
    // 5 quiet 100% moves + 1 huge sharp blunder at 12% accuracy
    const analyses: CapsMoveAnalysisInput[] = [
      { ply: 1, moverColor: 'w', evalWhiteCp: 20, accuracy: 100, quality: 'book' },
      { ply: 2, moverColor: 'b', evalWhiteCp: 20, accuracy: 100, quality: 'book' },
      { ply: 3, moverColor: 'w', evalWhiteCp: 25, accuracy: 99, quality: 'best' },
      { ply: 4, moverColor: 'b', evalWhiteCp: 25, accuracy: 98, quality: 'best' },
      { ply: 5, moverColor: 'w', evalWhiteCp: 30, accuracy: 99, quality: 'best' },
      { ply: 6, moverColor: 'b', evalWhiteCp: 35, accuracy: 95, quality: 'good' },
      { ply: 7, moverColor: 'w', evalWhiteCp: -550, accuracy: 12, quality: 'blunder' },
      { ply: 8, moverColor: 'b', evalWhiteCp: -560, accuracy: 100, quality: 'great' },
    ];

    const caps = computeCapsGameAccuracy(analyses, 'w');
    const whiteFlatMean = computeAverageAccuracy([100, 99, 99, 12]); // 78

    // Volatility weighting + harmonic blend punishes the sharp blunder well below the 78% flat mean
    expect(caps.whiteAccuracy).toBeLessThan(whiteFlatMean - 10);
    expect(caps.blackAccuracy).toBeGreaterThanOrEqual(96);
    expect(caps.overallAccuracy).toBe(caps.whiteAccuracy);
    expect(caps.whiteCounts.blunder).toBe(1);
    expect(caps.whiteCounts.book).toBe(1);
    expect(caps.blackCounts.great).toBe(1);
    expect(caps.counts.book).toBe(2);
  });

  it('orchestrates 2-pass PGN game review with book tagging and Pass 2 depth-16 refinement', async () => {
    // Italian Game where White blunders on ply 7 with a3? or Qh5? -> let's play 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Qh5??
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. a3 Nf6';
    const seenDepths: number[] = [];

    const mockPool: BatchEvaluatorLike = {
      async evaluateBatch(positions, opts) {
        const out = new Map<number, EngineAnalysis>();
        for (let i = 0; i < positions.length; i++) {
          const req = positions[i];
          seenDepths.push(req.depth);
          // Simulate ply 7 (position before ply 7 = index 6, after = index 7) having a big drop for White
          const cp = req.ply >= 7 ? -220 : 30;
          out.set(req.ply, {
            fen: req.fen,
            bestMove: req.ply === 6 ? 'c2c3' : 'd7d6',
            ponder: null,
            depth: req.depth,
            lines: [
              { multipv: 1, depth: req.depth, score: { type: 'cp', value: cp }, pv: ['c2c3'] },
              { multipv: 2, depth: req.depth, score: { type: 'cp', value: cp - 40 }, pv: ['d2d3'] },
            ],
          });
          opts?.onProgress?.(i + 1, positions.length);
        }
        return out;
      },
    };

    const result = await reviewPgnGame(pgn, {
      pool: mockPool,
      pass1Depth: 12,
      pass2Depth: 16,
    });

    expect(result.opening?.eco).toBe('C50');
    expect(result.opening?.name).toContain('Italian');
    // Plies 1..6 are in ECO book
    expect(result.plies.slice(0, 6).every((p) => p.classification.quality === 'book')).toBe(
      true,
    );
    // Ply 7 dropped from +30 to -220 -> flagged as turning point and refined at depth 16
    expect(result.turningPoints).toContain(7);
    expect(seenDepths).toContain(12);
    expect(seenDepths).toContain(16);
    expect(result.plies[6].explanationEn.length).toBeGreaterThan(10);
    expect(result.plies[6].explanationEs.length).toBeGreaterThan(10);
  });

  it('supports MultiPV up to 12 and parallel StockfishPool batch ordering with abort', async () => {
    expect(clampEngineMultiPV(12)).toBe(12);
    expect(clampEngineMultiPV(20)).toBe(12);
    expect(clampEngineMultiPV(0)).toBe(1);

    let terminatedCount = 0;
    const createFakeWorker = (): Worker => {
      const workerLike = {
        onmessage: null as ((ev: MessageEvent) => void) | null,
        onerror: null as ((ev: ErrorEvent) => void) | null,
        postMessage(cmd: string) {
          const emit = (line: string) => {
            setTimeout(() => {
              workerLike.onmessage?.({ data: line } as MessageEvent);
            }, 0);
          };
          if (cmd === 'uci') {
            emit('uciok');
          } else if (cmd === 'isready') {
            emit('readyok');
          } else if (cmd.startsWith('go ')) {
            emit('info depth 12 multipv 1 score cp 45 pv e2e4 e7e5');
            emit('info depth 12 multipv 2 score cp 10 pv d2d4 d7d5');
            emit('bestmove e2e4 ponder e7e5');
          }
        },
        terminate() {
          terminatedCount += 1;
        },
      };
      return workerLike as unknown as Worker;
    };

    const pool = new StockfishPool({ workerCount: 2, workerFactory: createFakeWorker });
    const progressCalls: Array<[number, number]> = [];
    const results = await pool.evaluateBatch(
      [
        { ply: 5, fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', depth: 12, multiPV: 2 },
        { ply: 2, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 12, multiPV: 2 },
        { ply: 9, fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', depth: 12, multiPV: 2 },
      ],
      {
        onProgress: (done, total) => progressCalls.push([done, total]),
      },
    );

    // Must preserve exact input ply order
    expect(Array.from(results.keys())).toEqual([5, 2, 9]);
    expect(results.get(2)?.bestMove).toBe('e2e4');
    expect(results.get(2)?.lines.length).toBe(2);
    expect(progressCalls.length).toBe(3);
    expect(progressCalls[2]).toEqual([3, 3]);

    // Pre-aborted signal rejects with AbortError
    const ac = new AbortController();
    ac.abort();
    await expect(
      pool.evaluateBatch(
        [{ ply: 1, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 10, multiPV: 1 }],
        { signal: ac.signal },
      ),
    ).rejects.toThrow(/abort/i);

    pool.dispose();
    expect(terminatedCount).toBe(2);
  });
});
