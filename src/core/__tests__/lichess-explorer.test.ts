import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MASTER_BOOK_SEED_LINES } from '../../data/masterOpeningBook';
import {
  LICHESS_PKCE_STORAGE_KEY,
  buildLichessPkceAuthorizeUrl,
  completeLichessPkceCallback,
  disconnectLichessAccount,
  getExplorerRateLimitRemainingMs,
  getLichessAuthStatus,
  isLichessConnected,
  queryHybridOpeningExplorer,
  queryLiveLichessExplorer,
  queryOfflineOpeningExplorer,
  resetLichessExplorerStateForTests,
} from '../cloud/LichessExplorerService';
import { clearAllIndexedDbStores, idbGet } from '../storage/IndexedDbStore';

function fenAfterMoves(moves: readonly string[]): string {
  const chess = new Chess();
  for (const m of moves) {
    const res = chess.move(m);
    if (!res) {
      throw new Error(`Illegal test move "${m}" in sequence ${moves.join(' ')}`);
    }
  }
  return chess.fen();
}

describe('Hybrid Opening Explorer & Lichess OAuth2 PKCE', () => {
  beforeEach(async () => {
    await clearAllIndexedDbStores();
    resetLichessExplorerStateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates that every curated master opening book seed line is 100% legal in chess.js', () => {
    expect(MASTER_BOOK_SEED_LINES.length).toBeGreaterThan(40);
    for (const line of MASTER_BOOK_SEED_LINES) {
      const chess = new Chess();
      for (const san of line.moves) {
        expect(chess.move(san)).not.toBeNull();
      }
      expect(line.white + line.draws + line.black).toBeGreaterThan(0);
    }
  });

  it('resolves starting position, 1.e4, 1.d4, and 1.e4 c5 completely offline with zero network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Starting position
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const startRes = await queryOfflineOpeningExplorer(startFen);
    expect(startRes.source).toBe('offline');
    expect(startRes.total).toBeGreaterThan(100_000);
    const topStartMoves = startRes.moves.slice(0, 4).map((m) => m.san);
    expect(topStartMoves).toContain('e4');
    expect(topStartMoves).toContain('d4');
    expect(topStartMoves).toContain('Nf3');
    expect(topStartMoves).toContain('c4');
    expect(startRes.moves[0].san).toBe('e4');
    expect(startRes.moves[0].averageRating).toBeGreaterThan(2350);

    // Verify IndexedDB openingBooks cache was populated
    const cachedStart = await idbGet('openingBooks', `offline:v1:${startRes.zobristHex}`);
    expect(cachedStart).toBeDefined();

    // 1.e4
    const e4Res = await queryOfflineOpeningExplorer(fenAfterMoves(['e4']));
    expect(e4Res.source).toBe('offline');
    expect(e4Res.opening?.eco).toBe('B00');
    const e4Replies = e4Res.moves.map((m) => m.san);
    expect(e4Replies).toContain('c5');
    expect(e4Replies).toContain('e5');
    expect(e4Replies).toContain('e6');
    expect(e4Replies).toContain('c6');

    // 1.d4
    const d4Res = await queryOfflineOpeningExplorer(fenAfterMoves(['d4']));
    expect(d4Res.source).toBe('offline');
    expect(d4Res.opening?.eco).toBe('A40');
    const d4Replies = d4Res.moves.map((m) => m.san);
    expect(d4Replies).toContain('Nf6');
    expect(d4Replies).toContain('d5');

    // 1.e4 c5 (Sicilian Defense)
    const sicilianRes = await queryOfflineOpeningExplorer(fenAfterMoves(['e4', 'c5']));
    expect(sicilianRes.source).toBe('offline');
    expect(sicilianRes.opening?.eco).toBe('B20');
    expect(sicilianRes.opening?.name).toContain('Sicilian');
    const sicilianReplies = sicilianRes.moves.map((m) => m.san);
    expect(sicilianReplies[0]).toBe('Nf3');
    expect(sicilianReplies).toContain('Nc3');
    expect(sicilianReplies).toContain('c3');

    // Zero network requests attempted
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('merges transpositions identically via normalized FEN + 64-bit Zobrist hash', async () => {
    const fenOrderA = fenAfterMoves(['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'd5']);
    const fenOrderB = fenAfterMoves(['d4', 'd5', 'c4', 'e6', 'Nf3', 'Nf6']);

    const resA = await queryOfflineOpeningExplorer(fenOrderA);
    const resB = await queryOfflineOpeningExplorer(fenOrderB);

    expect(resA.zobristHex).toBe(resB.zobristHex);
    expect(resA.fenKey).toBe(resB.fenKey);
    expect(resA.total).toBe(resB.total);
    expect(resA.moves.length).toBeGreaterThan(0);
    expect(resA.moves).toEqual(resB.moves);
  });

  it('returns clean authRequired: true on HTTP 401 and falls back to offline book in hybrid mode', async () => {
    const sicilianFen = fenAfterMoves(['e4', 'c5']);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }));

    const live401 = await queryLiveLichessExplorer(sicilianFen, { db: 'masters' });
    expect(live401.authRequired).toBe(true);
    expect(live401.source).toBe('lichess-masters');
    expect(live401.moves).toHaveLength(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 401 response must NOT be cached — hybrid mode retries and falls back gracefully to offline moves
    fetchSpy.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));
    const offlineReadySpy = vi.fn();

    const hybrid = await queryHybridOpeningExplorer(sicilianFen, {
      mode: 'hybrid',
      db: 'masters',
      onOfflineReady: offlineReadySpy,
    });

    expect(offlineReadySpy).toHaveBeenCalledTimes(1);
    expect(hybrid.authRequired).toBe(true);
    expect(hybrid.offlineFallback).toBe(true);
    expect(hybrid.source).toBe('offline');
    expect(hybrid.moves.length).toBeGreaterThan(0);
    expect(hybrid.moves[0].san).toBe('Nf3');
  });

  it('completes pure client-side Lichess OAuth2 PKCE flow, sends Bearer token, caches HTTP 200, and disconnects cleanly', async () => {
    expect(isLichessConnected()).toBe(false);
    expect(getLichessAuthStatus().connected).toBe(false);

    const redirectUri = 'https://eloquest.hasielhassan.com/arena';
    const { url, state } = await buildLichessPkceAuthorizeUrl(redirectUri);

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://lichess.org/oauth');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('code_challenge')?.length).toBeGreaterThanOrEqual(40);
    expect(parsed.searchParams.get('state')).toBe(state);
    expect(parsed.searchParams.get('redirect_uri')).toBe(redirectUri);

    // Mock Lichess token exchange
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'lip_test_pkce_token_12345',
          token_type: 'Bearer',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const status = await completeLichessPkceCallback('auth_code_xyz', state, redirectUri);
    expect(status.connected).toBe(true);
    expect(status.expiresAt).toBeGreaterThan(Date.now());
    expect(isLichessConnected()).toBe(true);

    // Verify token exchange sent code_verifier (PKCE) and zero client_secret
    const [tokenUrl, tokenInit] = fetchSpy.mock.calls[0];
    expect(tokenUrl).toBe('https://lichess.org/api/token');
    const bodyParams = new URLSearchParams(String(tokenInit?.body ?? ''));
    expect(bodyParams.get('grant_type')).toBe('authorization_code');
    expect(bodyParams.get('code')).toBe('auth_code_xyz');
    expect(bodyParams.get('code_verifier')?.length).toBeGreaterThanOrEqual(43);
    expect(bodyParams.get('client_secret')).toBeNull();

    // Live explorer query now sends Bearer token and caches HTTP 200 in apiCache
    const e4Fen = fenAfterMoves(['e4']);
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          white: 50000,
          draws: 45000,
          black: 40000,
          opening: { eco: 'B00', name: "King's Pawn Game" },
          moves: [
            { uci: 'c7c5', san: 'c5', white: 22000, draws: 19000, black: 18000, averageRating: 2470 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const live = await queryLiveLichessExplorer(e4Fen, { db: 'masters' });
    expect(live.source).toBe('lichess-masters');
    expect(live.total).toBe(135000);
    expect(live.moves[0].san).toBe('c5');

    const [, explorerInit] = fetchSpy.mock.calls[1];
    const reqHeaders = explorerInit?.headers as Record<string, string>;
    expect(reqHeaders.Authorization).toBe('Bearer lip_test_pkce_token_12345');

    // Second lookup hits IndexedDB apiCache without calling fetch again
    const cachedLive = await queryLiveLichessExplorer(e4Fen, { db: 'masters' });
    expect(cachedLive.total).toBe(135000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 1-click disconnect purges token immediately
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await disconnectLichessAccount();
    expect(isLichessConnected()).toBe(false);
    expect(getLichessAuthStatus().connected).toBe(false);
    expect(LICHESS_PKCE_STORAGE_KEY).toBe('eloquest_lichess_pkce_v1');
  });

  it('enforces 60-second backoff on HTTP 429 rate-limit responses', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));

    const first = await queryLiveLichessExplorer(fenAfterMoves(['d4']), { db: 'lichess' });
    expect(first.rateLimited).toBe(true);
    expect(first.retryAfterMs).toBeGreaterThanOrEqual(59_000);
    expect(getExplorerRateLimitRemainingMs()).toBeGreaterThan(50_000);

    // Subsequent call during backoff returns rateLimited without calling fetch
    const second = await queryLiveLichessExplorer(fenAfterMoves(['c4']), { db: 'lichess' });
    expect(second.rateLimited).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
