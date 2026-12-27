import { Chess } from 'chess.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHESS960_MAX_ID,
  CHESS960_MIN_ID,
  CHESS960_STANDARD_ID,
  generateChess960BackRank,
  generateChess960Position,
  getShredderCastlingFlags,
  isStandardStartPosition,
  validateChess960BackRank,
} from '../chess/Chess960';
import { stockfishService } from '../engine/StockfishService';

describe('Chess960 Scharnagl generator & validator', () => {
  afterEach(() => {
    stockfishService.terminate();
    vi.unstubAllGlobals();
  });

  it('generates standard chess back rank RNBQKBNR for Scharnagl #518', () => {
    expect(CHESS960_STANDARD_ID).toBe(518);
    expect(isStandardStartPosition(518)).toBe(true);
    expect(isStandardStartPosition(0)).toBe(false);
    expect(isStandardStartPosition(959)).toBe(false);

    expect(generateChess960BackRank(518)).toBe('RNBQKBNR');
    expect(generateChess960BackRank(0)).toBe('BBQNNRKR');
    expect(generateChess960BackRank(959)).toBe('RKRNNQBB');

    const standard = generateChess960Position(518);
    expect(standard.id).toBe(518);
    expect(standard.backRank).toBe('RNBQKBNR');
    expect(standard.fen).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(standard.shredderCastling).toBe('AHah');
  });

  it('validates all 960 Scharnagl positions for unique back ranks, opposite-color bishops, king between rooks, and valid FENs', () => {
    const seenBackRanks = new Set<string>();

    for (let id = CHESS960_MIN_ID; id <= CHESS960_MAX_ID; id++) {
      const pos = generateChess960Position(id);
      expect(pos.id).toBe(id);
      expect(pos.backRank).toHaveLength(8);
      expect(validateChess960BackRank(pos.backRank)).toBe(true);
      seenBackRanks.add(pos.backRank);

      // Opposite-color bishops
      const bishopIndices: number[] = [];
      const rookIndices: number[] = [];
      let kingIndex = -1;
      for (let file = 0; file < 8; file++) {
        const ch = pos.backRank[file];
        if (ch === 'B') bishopIndices.push(file);
        if (ch === 'R') rookIndices.push(file);
        if (ch === 'K') kingIndex = file;
      }

      expect(bishopIndices).toHaveLength(2);
      expect(bishopIndices[0] % 2).not.toBe(bishopIndices[1] % 2);

      // King strictly between both rooks
      expect(rookIndices).toHaveLength(2);
      expect(rookIndices[0]).toBeLessThan(kingIndex);
      expect(kingIndex).toBeLessThan(rookIndices[1]);

      // Valid Shredder castling flags (4 letters: 2 uppercase + 2 lowercase matching rook files)
      expect(pos.shredderCastling).toMatch(/^[A-H]{2}[a-h]{2}$/);
      expect(getShredderCastlingFlags(pos.backRank)).toBe(pos.shredderCastling);

      // Valid FEN loadable by chess.js with legal moves
      const chess = new Chess(pos.fen);
      expect(chess.turn()).toBe('w');
      expect(chess.moves().length).toBeGreaterThanOrEqual(18);
    }

    // All 960 starting back ranks must be unique
    expect(seenBackRanks.size).toBe(960);
  });

  it('rejects invalid Chess960 back ranks and out-of-range IDs', () => {
    expect(validateChess960BackRank('BBNQKRNR')).toBe(false); // king not between rooks? Wait: R at 5, 7, K at 4 -> false
    expect(validateChess960BackRank('RBNQKBBR')).toBe(false); // 3 bishops / missing knight
    expect(validateChess960BackRank('RBNQKNNR')).toBe(false); // missing bishop
    expect(validateChess960BackRank('BNNQKRBR')).toBe(false); // same-color bishops (files 0 and 6)
    expect(validateChess960BackRank('KRQNNBBR')).toBe(false); // king left of both rooks
    expect(validateChess960BackRank('RNBQKBN')).toBe(false); // wrong length

    expect(() => generateChess960BackRank(-1)).toThrow(RangeError);
    expect(() => generateChess960BackRank(960)).toThrow(RangeError);
    expect(() => generateChess960BackRank(518.5)).toThrow(RangeError);
    expect(() => generateChess960BackRank(Number.NaN)).toThrow(RangeError);
  });

  it('generates valid random Chess960 positions when id is omitted', () => {
    for (let i = 0; i < 15; i++) {
      const pos = generateChess960Position();
      expect(Number.isInteger(pos.id)).toBe(true);
      expect(pos.id).toBeGreaterThanOrEqual(0);
      expect(pos.id).toBeLessThanOrEqual(959);
      expect(validateChess960BackRank(pos.backRank)).toBe(true);
      expect(() => new Chess(pos.fen)).not.toThrow();
    }
  });

  it('toggles Stockfish UCI_Chess960 option only when chess960 flag changes', async () => {
    const sentCommands: string[] = [];

    class MockStockfishWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;

      postMessage(cmd: string): void {
        sentCommands.push(cmd);
        if (cmd === 'uci') {
          queueMicrotask(() => this.onmessage?.({ data: 'uciok' } as MessageEvent));
        } else if (cmd === 'isready') {
          queueMicrotask(() => this.onmessage?.({ data: 'readyok' } as MessageEvent));
        } else if (cmd.startsWith('go ')) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: 'info depth 4 multipv 1 score cp 20 pv e2e4',
            } as MessageEvent);
            this.onmessage?.({ data: 'bestmove e2e4' } as MessageEvent);
          });
        }
      }

      terminate(): void {
        // noop
      }
    }

    vi.stubGlobal('Worker', MockStockfishWorker);

    // 1. Standard chess (default): must NOT send UCI_Chess960
    const stdFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    await stockfishService.analyze({ fen: stdFen, depth: 4 });
    expect(stockfishService.isChess960Mode()).toBe(false);
    expect(sentCommands.some((c) => c.includes('UCI_Chess960'))).toBe(false);

    // 2. Chess960 request: sends UCI_Chess960 true
    const fischer = generateChess960Position(0);
    await stockfishService.analyzePosition({ fen: fischer.fen, depth: 4, chess960: true });
    expect(stockfishService.isChess960Mode()).toBe(true);
    expect(sentCommands.filter((c) => c === 'setoption name UCI_Chess960 value true')).toHaveLength(1);

    // 3. Consecutive Chess960 bot move: does NOT resend UCI_Chess960 true redundantly
    await stockfishService.getBotMove(fischer.fen, 1400, { chess960: true });
    expect(sentCommands.filter((c) => c === 'setoption name UCI_Chess960 value true')).toHaveLength(1);

    // 4. Switching back to standard chess: sends UCI_Chess960 false
    await stockfishService.getBotMove(stdFen, 1400);
    expect(stockfishService.isChess960Mode()).toBe(false);
    expect(sentCommands.filter((c) => c === 'setoption name UCI_Chess960 value false')).toHaveLength(1);
  });
});
