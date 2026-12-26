import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MASTER_CLASSICS } from '../../data/masterClassics';
import {
  CURATED_NOTABLE_PLAYERS,
  LichessRateLimitError,
  countPiecesInFen,
  extractLichessStudyId,
  fetchLichessUserGames,
  getLichessRateLimitRemainingMs,
  parseMultiPgn,
  querySyzygyTablebase,
  resetLichessRateLimitForTests,
} from '../cloud/LichessService';
import { clearAllIndexedDbStores } from '../storage/IndexedDbStore';

describe('LichessService & Master Classics', () => {
  beforeEach(async () => {
    await clearAllIndexedDbStores();
    resetLichessRateLimitForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('counts pieces accurately in FEN strings', () => {
    expect(countPiecesInFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(32);
    expect(countPiecesInFen('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')).toBe(3);
    expect(countPiecesInFen('6k1/5p2/6p1/8/8/8/5PPP/4R1K1 w - - 0 1')).toBe(8);
    expect(countPiecesInFen('8/5k2/8/8/3R4/8/2P2K2/1r4b1 w - - 0 1')).toBe(6);
    expect(countPiecesInFen('')).toBe(0);
  });

  it('strictly gates Syzygy tablebase queries to <= 7 pieces and returns null without calling fetch when > 7', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Starting position: 32 pieces
    const startResult = await querySyzygyTablebase(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    );
    expect(startResult).toBeNull();

    // 8-piece endgame: still strictly above 7-piece Syzygy gate
    const eightPieceResult = await querySyzygyTablebase(
      '4k3/5pp1/8/8/8/8/5PP1/3RK2R w - - 0 1',
    );
    expect(countPiecesInFen('4k3/5pp1/8/8/8/8/5PP1/3RK2R w - - 0 1')).toBe(8);
    expect(eightPieceResult).toBeNull();

    // Confirm zero network calls were attempted
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('queries and caches <= 7 piece Syzygy tablebase positions and fails gracefully offline', async () => {
    const endgameFen = '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1';
    expect(countPiecesInFen(endgameFen)).toBe(3);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          category: 'win',
          dtm: 15,
          dtz: 1,
          checkmate: false,
          stalemate: false,
          moves: [
            {
              uci: 'e6d6',
              san: 'Kd6',
              category: 'loss',
              dtm: -14,
              dtz: -2,
              checkmate: false,
              stalemate: false,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const first = await querySyzygyTablebase(endgameFen);
    expect(first).not.toBeNull();
    expect(first?.category).toBe('win');
    expect(first?.dtm).toBe(15);
    expect(first?.moves[0]?.san).toBe('Kd6');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Second lookup hits IndexedDB apiCache without another fetch
    const second = await querySyzygyTablebase(endgameFen);
    expect(second?.category).toBe('win');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Offline failure on uncached <= 7 piece position returns null gracefully
    fetchSpy.mockRejectedValueOnce(new Error('Network offline'));
    const offline = await querySyzygyTablebase('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1');
    expect(offline).toBeNull();
  });

  it('extracts Lichess study IDs from raw IDs and URLs', () => {
    expect(extractLichessStudyId('AbCd1234')).toBe('AbCd1234');
    expect(extractLichessStudyId('https://lichess.org/study/XyZ98765')).toBe('XyZ98765');
    expect(extractLichessStudyId('https://lichess.org/study/XyZ98765/chap1234')).toBe('XyZ98765');
    expect(extractLichessStudyId('not-a-valid-study')).toBeNull();
  });

  it('enforces 60-second backoff on HTTP 429 rate-limit responses', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));

    await expect(fetchLichessUserGames('DrNykterstein', { max: 5 })).rejects.toBeInstanceOf(
      LichessRateLimitError,
    );
    expect(getLichessRateLimitRemainingMs()).toBeGreaterThan(50_000);

    // Subsequent call during backoff rejects immediately without calling fetch again
    await expect(fetchLichessUserGames('Alireza2003', { max: 5 })).rejects.toBeInstanceOf(
      LichessRateLimitError,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('parses Lichess user games NDJSON cleanly and caches in IndexedDB', async () => {
    const ndjson = [
      JSON.stringify({
        id: 'gmTest01',
        perf: 'blitz',
        createdAt: Date.UTC(2026, 4, 15),
        status: 'mate',
        winner: 'white',
        players: {
          white: { user: { name: 'DrNykterstein', title: 'GM' }, rating: 3250 },
          black: { user: { name: 'Alireza2003', title: 'GM' }, rating: 3190 },
        },
        opening: { eco: 'C50', name: 'Italian Game' },
        moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5',
      }),
    ].join('\n');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(ndjson, { status: 200 }));

    const games = await fetchLichessUserGames('DrNykterstein', { max: 5 });
    expect(games).toHaveLength(1);
    expect(games[0].id).toBe('gmTest01');
    expect(games[0].source).toBe('lichess-user');
    expect(games[0].white).toBe('DrNykterstein');
    expect(games[0].whiteElo).toBe(3250);
    expect(games[0].result).toBe('1-0');
    expect(games[0].eco).toBe('C50');
    expect(games[0].movesSan).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
    expect(games[0].url).toBe('https://lichess.org/gmTest01');

    // Cached repeat call skips network
    const cached = await fetchLichessUserGames('DrNykterstein', { max: 5 });
    expect(cached).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('parses multi-game PGN with comments, nested variations, NAGs, and custom FENs', () => {
    const multiPgn = `
[Event "Training Match 1"]
[Date "2026.05.01"]
[White "Player A"]
[Black "Player B"]
[WhiteElo "1850"]
[BlackElo "1820"]
[ECO "C41"]
[Result "1-0"]

1. e4 { Best by test [%clk 0:05:00] } e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6)
2. Nf3 $1 Nc6! 3. Bb5 a6 1-0

[Event "Custom Endgame Study"]
[White "White"]
[Black "Black"]
[SetUp "1"]
[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"]
[Result "1-0"]

1. Rd8# { Back-rank mate } 1-0
`;

    const parsed = parseMultiPgn(multiPgn);
    expect(parsed).toHaveLength(2);

    expect(parsed[0].event).toBe('Training Match 1');
    expect(parsed[0].white).toBe('Player A');
    expect(parsed[0].whiteElo).toBe(1850);
    expect(parsed[0].eco).toBe('C41');
    expect(parsed[0].result).toBe('1-0');
    expect(parsed[0].movesSan).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);

    expect(parsed[1].event).toBe('Custom Endgame Study');
    expect(parsed[1].movesSan).toEqual(['Rd8#']);
  });

  it('provides curated notable public Lichess players', () => {
    expect(CURATED_NOTABLE_PLAYERS.length).toBeGreaterThanOrEqual(6);
    const usernames = CURATED_NOTABLE_PLAYERS.map((p) => p.username);
    expect(usernames).toContain('DrNykterstein');
    expect(usernames).toContain('Alireza2003');
  });

  it('verifies 100% of MASTER_CLASSICS PGNs replay legally on chess.js with bilingual notes', () => {
    expect(MASTER_CLASSICS.length).toBeGreaterThanOrEqual(20);
    expect(MASTER_CLASSICS.length).toBeLessThanOrEqual(24);

    const ids = new Set<string>();

    for (const classic of MASTER_CLASSICS) {
      expect(ids.has(classic.id)).toBe(false);
      ids.add(classic.id);

      expect(classic.source).toBe('classic');
      expect(classic.eco).toMatch(/^[A-E]\d{2}$/);
      expect(classic.year).toBeGreaterThanOrEqual(1700);
      expect(classic.noteEn && classic.noteEn.trim().length > 10).toBe(true);
      expect(classic.noteEs && classic.noteEs.trim().length > 10).toBe(true);
      expect(classic.movesSan.length).toBeGreaterThanOrEqual(10);

      // Verify direct replay on chess.js
      const chess = new Chess();
      for (let i = 0; i < classic.movesSan.length; i++) {
        const move = chess.move(classic.movesSan[i]);
        expect(move, `Illegal move ${classic.movesSan[i]} at ply ${i + 1} in ${classic.id}`).not.toBeNull();
      }

      // Verify full PGN round-trip through parseMultiPgn
      const reparsed = parseMultiPgn(classic.pgn, 'classic');
      expect(reparsed, `Failed to parse PGN for ${classic.id}`).toHaveLength(1);
      expect(reparsed[0].movesSan).toEqual(classic.movesSan);
    }
  });
});
