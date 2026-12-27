import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeSeekRatingWindow,
  findBestMatchPairs,
  getSpeedBucket,
  MatchmakingClient,
  type MatchFoundPayload,
  type MatchmakingStatus,
  type SeekEntry,
} from '../cloud/MatchmakingClient';

function makeSeek(overrides: Partial<SeekEntry> & { id: string }): SeekEntry {
  return {
    playerId: `player-${overrides.id}`,
    displayName: `Player ${overrides.id}`,
    rating: 1200,
    rd: 50,
    colorBalance: 0,
    baseSeconds: 300,
    incrementSeconds: 0,
    rated: true,
    variant: 'standard',
    queuedAt: 1_000_000,
    ...overrides,
  };
}

describe('Matchmaking pairing algorithm (findBestMatchPairs)', () => {
  it('classifies time controls into bullet (<180s), blitz (180..599s), and rapid (>=600s)', () => {
    expect(getSpeedBucket(60)).toBe('bullet');
    expect(getSpeedBucket(120)).toBe('bullet');
    expect(getSpeedBucket(179)).toBe('bullet');
    expect(getSpeedBucket(180)).toBe('blitz');
    expect(getSpeedBucket(300)).toBe('blitz');
    expect(getSpeedBucket(599)).toBe('blitz');
    expect(getSpeedBucket(600)).toBe('rapid');
    expect(getSpeedBucket(900)).toBe('rapid');
    expect(getSpeedBucket(0)).toBe('rapid');
  });

  it('buckets strictly by (baseSeconds, incrementSeconds, rated, variant)', () => {
    const t0 = 1_000_000;
    const seekers: SeekEntry[] = [
      makeSeek({ id: 'a', baseSeconds: 300, incrementSeconds: 0, rated: true, variant: 'standard' }),
      makeSeek({ id: 'b', baseSeconds: 300, incrementSeconds: 2, rated: true, variant: 'standard' }),
      makeSeek({ id: 'c', baseSeconds: 180, incrementSeconds: 0, rated: true, variant: 'standard' }),
      makeSeek({ id: 'd', baseSeconds: 300, incrementSeconds: 0, rated: false, variant: 'standard' }),
      makeSeek({ id: 'e', baseSeconds: 300, incrementSeconds: 0, rated: true, variant: 'chess960' }),
    ];

    // None share all four bucket keys
    expect(findBestMatchPairs(seekers, t0)).toEqual([]);

    // Adding exact matches for 'a' (standard) and 'e' (chess960) pairs both buckets cleanly
    const withMatches = [
      ...seekers,
      makeSeek({ id: 'a2', baseSeconds: 300, incrementSeconds: 0, rated: true, variant: 'standard', rating: 1210 }),
      makeSeek({ id: 'e2', baseSeconds: 300, incrementSeconds: 0, rated: true, variant: 'chess960', rating: 1190 }),
    ];

    const pairs = findBestMatchPairs(withMatches, t0);
    expect(pairs).toHaveLength(2);

    const variants = pairs.map((p) => p.white.variant).sort();
    expect(variants).toEqual(['chess960', 'standard']);

    const standardPair = pairs.find((p) => p.white.variant === 'standard')!;
    expect([standardPair.white.id, standardPair.black.id].sort()).toEqual(['a', 'a2']);

    const c960Pair = pairs.find((p) => p.white.variant === 'chess960')!;
    expect([c960Pair.white.id, c960Pair.black.id].sort()).toEqual(['e', 'e2']);
  });

  it('enforces initial ±75 rating window and expands by +50 every 5s up to ±400 plus RD widening', () => {
    const t0 = 1_000_000;
    const lowRdSeeker = makeSeek({ id: 'a', rating: 1200, rd: 50, queuedAt: t0 });

    // Direct window calculations for rd = 50 (0 RD bonus)
    expect(computeSeekRatingWindow(lowRdSeeker, t0)).toBe(75);
    expect(computeSeekRatingWindow(lowRdSeeker, t0 + 5_000)).toBe(125);
    expect(computeSeekRatingWindow(lowRdSeeker, t0 + 10_000)).toBe(175);
    expect(computeSeekRatingWindow(lowRdSeeker, t0 + 20_000)).toBe(275);
    expect(computeSeekRatingWindow(lowRdSeeker, t0 + 60_000)).toBe(400);

    // High-RD widening: Math.min(120, Math.round((rd - 50) * 0.4))
    expect(computeSeekRatingWindow({ queuedAt: t0, rd: 200 }, t0)).toBe(75 + 60);
    expect(computeSeekRatingWindow({ queuedAt: t0, rd: 350 }, t0)).toBe(75 + 120);
    expect(computeSeekRatingWindow({ queuedAt: t0, rd: 500 }, t0)).toBe(75 + 120);

    // Pair separated by 75 matches immediately at t0; 150 does not
    const diff75 = [
      makeSeek({ id: 'a', rating: 1200, rd: 50, queuedAt: t0 }),
      makeSeek({ id: 'b', rating: 1275, rd: 50, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(diff75, t0)).toHaveLength(1);

    const diff150 = [
      makeSeek({ id: 'a', rating: 1200, rd: 50, queuedAt: t0 }),
      makeSeek({ id: 'b', rating: 1350, rd: 50, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(diff150, t0)).toHaveLength(0);
    expect(findBestMatchPairs(diff150, t0 + 5_000)).toHaveLength(0); // ±125 < 150
    expect(findBestMatchPairs(diff150, t0 + 10_000)).toHaveLength(1); // ±175 >= 150

    // Pair separated by 250 fails at 10s (±175) and matches at 20s (±275)
    const diff250 = [
      makeSeek({ id: 'a', rating: 1200, rd: 50, queuedAt: t0 }),
      makeSeek({ id: 'b', rating: 1450, rd: 50, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(diff250, t0 + 10_000)).toHaveLength(0);
    expect(findBestMatchPairs(diff250, t0 + 20_000)).toHaveLength(1);

    // Pair separated by 450 never matches at rd = 50 (capped at ±400)
    const diff450 = [
      makeSeek({ id: 'a', rating: 1200, rd: 50, queuedAt: t0 }),
      makeSeek({ id: 'b', rating: 1650, rd: 50, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(diff450, t0 + 120_000)).toHaveLength(0);

    // High-RD provisional players (rd = 350 -> +120 widening) match at 180 diff immediately (75+120=195)
    const provisionalPair = [
      makeSeek({ id: 'a', rating: 1200, rd: 350, queuedAt: t0 }),
      makeSeek({ id: 'b', rating: 1380, rd: 350, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(provisionalPair, t0)).toHaveLength(1);
  });

  it('assigns White to the player with lower colorBalance regardless of input order', () => {
    const t0 = 1_000_000;
    const moreWhite = makeSeek({ id: 'w-heavy', rating: 1300, colorBalance: 2, queuedAt: t0 });
    const moreBlack = makeSeek({ id: 'b-heavy', rating: 1310, colorBalance: -1, queuedAt: t0 });

    const pair1 = findBestMatchPairs([moreWhite, moreBlack], t0);
    expect(pair1).toHaveLength(1);
    expect(pair1[0].white.id).toBe('b-heavy');
    expect(pair1[0].black.id).toBe('w-heavy');

    const pair2 = findBestMatchPairs([moreBlack, moreWhite], t0);
    expect(pair2).toHaveLength(1);
    expect(pair2[0].white.id).toBe('b-heavy');
    expect(pair2[0].black.id).toBe('w-heavy');
  });

  it('avoids self-matching and recent-opponent rematches within 15s', () => {
    const t0 = 1_000_000;

    // Same playerId on two tabs must never match
    const sameUser = [
      makeSeek({ id: 'sock-1', playerId: 'user-42', rating: 1400, queuedAt: t0 }),
      makeSeek({ id: 'sock-2', playerId: 'user-42', rating: 1400, queuedAt: t0 }),
    ];
    expect(findBestMatchPairs(sameUser, t0 + 30_000)).toEqual([]);

    // Recent opponent blocked within 15s, allowed once 15s elapsed
    const recentPair = [
      makeSeek({
        id: 'sock-a',
        playerId: 'alice',
        rating: 1400,
        queuedAt: t0,
        lastOpponentId: 'bob',
      }),
      makeSeek({
        id: 'sock-b',
        playerId: 'bob',
        rating: 1405,
        queuedAt: t0,
        lastOpponentId: 'alice',
      }),
    ];
    expect(findBestMatchPairs(recentPair, t0 + 5_000)).toHaveLength(0);
    expect(findBestMatchPairs(recentPair, t0 + 14_999)).toHaveLength(0);
    expect(findBestMatchPairs(recentPair, t0 + 15_000)).toHaveLength(1);

    // When a 3rd player (1385) is present within the 15s cooldown, Alice (1400) pairs with Charlie (diff 15) instead of Bob (1405)
    const withThird = [
      ...recentPair,
      makeSeek({ id: 'sock-c', playerId: 'charlie', rating: 1385, queuedAt: t0 }),
    ];
    const pairs = findBestMatchPairs(withThird, t0 + 5_000);
    expect(pairs).toHaveLength(1);
    const ids = [pairs[0].white.playerId, pairs[0].black.playerId].sort();
    expect(ids).toEqual(['alice', 'charlie']);
  });

  it('greedily selects closest-rated non-overlapping pairs in a multi-player bucket', () => {
    const t0 = 1_000_000;
    const seekers = [
      makeSeek({ id: 'p1', rating: 1180, queuedAt: t0 }),
      makeSeek({ id: 'p2', rating: 1420, queuedAt: t0 }),
      makeSeek({ id: 'p3', rating: 1190, queuedAt: t0 }),
      makeSeek({ id: 'p4', rating: 1405, queuedAt: t0 }),
    ];

    const pairs = findBestMatchPairs(seekers, t0);
    expect(pairs).toHaveLength(2);
    const pairSets = pairs.map((p) => [p.white.id, p.black.id].sort());
    expect(pairSets).toContainEqual(['p1', 'p3']);
    expect(pairSets).toContainEqual(['p2', 'p4']);
  });
});

describe('MatchmakingClient WebSocket lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('connects to /api/matchmaking/ws, sends seek, handles matched payload, and supports cancel', () => {
    const sentFrames: string[] = [];
    const listeners: Record<string, Array<(ev?: unknown) => void>> = {};
    let openedUrl = '';
    let closedCount = 0;

    class MockWebSocket {
      static readonly OPEN = 1;
      readyState = 1;
      constructor(url: string) {
        openedUrl = url;
      }
      addEventListener(type: string, cb: (ev?: unknown) => void) {
        listeners[type] = listeners[type] ?? [];
        listeners[type].push(cb);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        closedCount += 1;
      }
    }

    const stored = new Map<string, string>();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal('location', { protocol: 'https:', host: 'eloquest.example' });
    vi.stubGlobal('sessionStorage', {
      setItem: (k: string, v: string) => stored.set(k, v),
    });

    const statuses: MatchmakingStatus[] = [];
    const matched: MatchFoundPayload[] = [];
    const client = new MatchmakingClient({
      onStatus: (s) => statuses.push(s),
      onMatched: (p) => matched.push(p),
    });

    client.startSeek({
      baseSeconds: 180,
      incrementSeconds: 2,
      rated: true,
      variant: 'chess960',
      playerName: 'Ada',
      rating: 1450,
      rd: 80,
      colorBalance: -1,
    });

    expect(openedUrl).toContain('wss://eloquest.example/api/matchmaking/ws?');
    expect(openedUrl).toContain('bucket=blitz');
    expect(statuses).toEqual(['connecting']);

    // Simulate open -> seek sent
    listeners.open?.forEach((cb) => cb());
    expect(statuses).toEqual(['connecting', 'searching']);
    expect(JSON.parse(sentFrames[0])).toMatchObject({
      type: 'seek',
      baseSeconds: 180,
      incrementSeconds: 2,
      rated: true,
      variant: 'chess960',
      playerName: 'Ada',
      rating: 1450,
      rd: 80,
      colorBalance: -1,
    });

    // Simulate matched server frame
    const matchFrame = {
      type: 'matched',
      roomCode: 'K7M9Q2',
      seatColor: 'w',
      seatToken: 'tok-secret-123',
      opponentName: 'Grace',
      opponentElo: 1465,
      baseSeconds: 180,
      incrementSeconds: 2,
      variant: 'chess960',
      rated: true,
    };
    listeners.message?.forEach((cb) => cb({ data: JSON.stringify(matchFrame) }));

    expect(statuses).toEqual(['connecting', 'searching', 'matched']);
    expect(matched).toHaveLength(1);
    expect(matched[0].roomCode).toBe('K7M9Q2');
    expect(matched[0].seatColor).toBe('w');
    expect(stored.get('eloquest_seat_K7M9Q2')).toBe('tok-secret-123');

    // Start a second seek and cancel it
    sentFrames.length = 0;
    statuses.length = 0;
    Object.keys(listeners).forEach((k) => delete listeners[k]);

    client.startSeek({
      baseSeconds: 60,
      incrementSeconds: 0,
      rated: false,
      variant: 'standard',
    });
    expect(openedUrl).toContain('bucket=bullet');
    listeners.open?.forEach((cb) => cb());
    client.cancelSeek();

    expect(sentFrames.some((f) => JSON.parse(f).type === 'cancel')).toBe(true);
    expect(statuses[statuses.length - 1]).toBe('cancelled');
    expect(closedCount).toBeGreaterThanOrEqual(1);
  });
});
