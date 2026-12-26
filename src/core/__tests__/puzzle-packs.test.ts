import { Chess } from 'chess.js';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_EXTENDED_PUZZLES,
  PUZZLE_PACKS,
  buildEscalatingRushQueue,
  loadPuzzlePack,
} from '../../data/puzzlePacks';
import {
  clearAllIndexedDbStores,
  getIndexedDbStats,
  idbClearStore,
  idbDelete,
  idbGet,
  idbGetAll,
  idbGetCached,
  idbPut,
  idbSetCached,
} from '../storage/IndexedDbStore';

function uciToMove(uci: string): { from: string; to: string; promotion?: string } {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length === 5 ? uci[4] : undefined,
  };
}

describe('Tiered Puzzle Packs & Unified IndexedDB Store', () => {
  beforeEach(async () => {
    await clearAllIndexedDbStores();
  });

  it('contains 80+ unique FIDE-legal puzzles across all 4 rating bands with legal setupMove and moves', () => {
    expect(PUZZLE_PACKS).toHaveLength(4);
    expect(ALL_EXTENDED_PUZZLES.length).toBeGreaterThanOrEqual(80);

    const seenIds = new Set<string>();
    const seenFens = new Set<string>();

    for (const pack of PUZZLE_PACKS) {
      expect(pack.puzzles.length).toBeGreaterThanOrEqual(20);
      expect(pack.labelEn.trim().length).toBeGreaterThan(0);
      expect(pack.labelEs.trim().length).toBeGreaterThan(0);

      for (const puzzle of pack.puzzles) {
        expect(seenIds.has(puzzle.id), `Duplicate puzzle ID ${puzzle.id}`).toBe(false);
        seenIds.add(puzzle.id);

        expect(seenFens.has(puzzle.fen), `Duplicate FEN in ${puzzle.id}`).toBe(false);
        seenFens.add(puzzle.fen);

        expect(puzzle.bandId).toBe(pack.id);
        expect(puzzle.rating).toBeGreaterThanOrEqual(pack.minRating);
        expect(puzzle.rating).toBeLessThanOrEqual(pack.maxRating);
        expect(puzzle.rd).toBeGreaterThan(0);
        expect(puzzle.themes.length).toBeGreaterThan(0);
        expect(puzzle.titleEn.trim().length).toBeGreaterThan(0);
        expect(puzzle.titleEs.trim().length).toBeGreaterThan(0);
        expect(puzzle.hintEn.trim().length).toBeGreaterThan(0);
        expect(puzzle.hintEs.trim().length).toBeGreaterThan(0);
        expect(puzzle.moves.length).toBeGreaterThan(0);

        const chess = new Chess(puzzle.fen);

        if (puzzle.setupMove) {
          const setupRes = chess.move(uciToMove(puzzle.setupMove));
          expect(
            setupRes,
            `Illegal setupMove "${puzzle.setupMove}" in ${puzzle.id} (${puzzle.fen})`,
          ).not.toBeNull();
        }

        for (let i = 0; i < puzzle.moves.length; i++) {
          const uci = puzzle.moves[i];
          const res = chess.move(uciToMove(uci));
          expect(
            res,
            `Illegal move "${uci}" at index ${i} in ${puzzle.id} (FEN: ${chess.fen()})`,
          ).not.toBeNull();
        }

        const expectsCheckmate = puzzle.themes.some(
          (theme) => theme === 'mateIn1' || theme === 'mateIn2' || theme === 'mateIn3',
        );
        if (expectsCheckmate) {
          expect(
            chess.isCheckmate(),
            `Puzzle ${puzzle.id} is tagged mate but final position is not checkmate (${chess.fen()})`,
          ).toBe(true);
        }
      }
    }
  });

  it('builds a monotonically escalating Puzzle Rush queue across difficulty bands', () => {
    const fullQueue = buildEscalatingRushQueue();
    expect(fullQueue.length).toBe(ALL_EXTENDED_PUZZLES.length);
    for (let i = 1; i < fullQueue.length; i++) {
      expect(fullQueue[i].rating).toBeGreaterThanOrEqual(fullQueue[i - 1].rating);
    }

    const sprintQueue = buildEscalatingRushQueue(24);
    expect(sprintQueue).toHaveLength(24);
    for (let i = 1; i < sprintQueue.length; i++) {
      expect(sprintQueue[i].rating).toBeGreaterThanOrEqual(sprintQueue[i - 1].rating);
    }
    expect(sprintQueue[0].bandId).toBe('beginner');
    expect(sprintQueue[sprintQueue.length - 1].bandId).toBe('master');
  });

  it('caches puzzle packs and API entries via IndexedDbStore in-memory fallback cleanly', async () => {
    // CRUD operations across stores
    await idbPut('games', 'g1', { id: 'g1', white: 'Alice' });
    await idbPut('games', 'g2', { id: 'g2', white: 'Bob' });
    expect(await idbGet<{ id: string; white: string }>('games', 'g1')).toEqual({
      id: 'g1',
      white: 'Alice',
    });
    expect(await idbGetAll('games')).toHaveLength(2);

    await idbDelete('games', 'g1');
    expect(await idbGet('games', 'g1')).toBeUndefined();
    expect(await idbGetAll('games')).toHaveLength(1);

    // TTL apiCache helpers
    await idbSetCached('test-key', { ok: true });
    expect(await idbGetCached<{ ok: boolean }>('test-key', 60_000)).toEqual({ ok: true });
    expect(await idbGetCached<{ ok: boolean }>('test-key', -1)).toBeUndefined();

    // loadPuzzlePack stores into puzzlePacks
    const clubPack = await loadPuzzlePack('club');
    expect(clubPack.id).toBe('club');
    expect(clubPack.puzzles.length).toBeGreaterThanOrEqual(20);

    const stats = await getIndexedDbStats();
    expect(stats.dbName).toBe('eloquest_db_v1');
    expect(stats.backend).toBe('memory');
    expect(stats.stores.games).toBe(1);
    expect(stats.stores.puzzlePacks).toBe(1);

    await idbClearStore('games');
    expect(await idbGetAll('games')).toHaveLength(0);
  });
});
