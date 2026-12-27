/**
 * Client-side WebSocket wrapper for ELOQUEST live matchmaking (`/api/matchmaking/ws`)
 * plus pure, deterministic pairing helpers shared with the `MatchmakingQueue` Durable Object.
 */

export type MatchmakingVariant = 'standard' | 'chess960';
export type MatchmakingSpeedBucket = 'bullet' | 'blitz' | 'rapid';

export interface SeekEntry {
  /** Unique connection or seek identifier. */
  id: string;
  /** Verified cloud player UUID when authenticated, or null for guests. */
  playerId: string | null;
  displayName: string;
  tag?: string | null;
  authenticated?: boolean;
  rating: number;
  rd: number;
  /** Positive means more recent White games; negative means more recent Black games. */
  colorBalance: number;
  baseSeconds: number;
  incrementSeconds: number;
  rated: boolean;
  variant: MatchmakingVariant;
  queuedAt: number;
  /** Optional playerId (or seek id) of the most recent opponent to avoid immediate rematches. */
  lastOpponentId?: string | null;
  /** Optional timestamp of the last match against `lastOpponentId` (defaults to `queuedAt`). */
  lastMatchAt?: number | null;
}

export interface MatchedPair {
  white: SeekEntry;
  black: SeekEntry;
  ratingDiff: number;
  bucketKey: string;
}

export const INITIAL_RATING_WINDOW = 75;
export const WINDOW_EXPANSION_STEP = 50;
export const WINDOW_EXPANSION_INTERVAL_MS = 5_000;
export const MAX_BASE_RATING_WINDOW = 400;
export const MAX_RD_WIDENING = 120;
export const RECENT_OPPONENT_COOLDOWN_MS = 15_000;

/**
 * Classifies a match time control into a speed pool bucket.
 * - `< 180s` (positive): bullet
 * - `180..599s`: blitz
 * - `>= 600s` (or unlimited `0`): rapid
 */
export function getSpeedBucket(baseSeconds: number): MatchmakingSpeedBucket {
  if (baseSeconds > 0 && baseSeconds < 180) return 'bullet';
  if (baseSeconds >= 180 && baseSeconds < 600) return 'blitz';
  return 'rapid';
}

/**
 * Computes the dynamic rating acceptance window for a seeker at `nowMs`.
 * Starts at ±75, expands by +50 every 5 seconds up to ±400, and widens for uncertain RDs
 * by `Math.min(120, Math.round((rd - 50) * 0.4))`.
 */
export function computeSeekRatingWindow(
  seeker: Pick<SeekEntry, 'queuedAt' | 'rd'>,
  nowMs: number,
): number {
  const waitedMs = Math.max(0, nowMs - seeker.queuedAt);
  const expansionSteps = Math.floor(waitedMs / WINDOW_EXPANSION_INTERVAL_MS);
  const baseWindow = Math.min(
    MAX_BASE_RATING_WINDOW,
    INITIAL_RATING_WINDOW + expansionSteps * WINDOW_EXPANSION_STEP,
  );
  const rdBonus = Math.max(0, Math.min(MAX_RD_WIDENING, Math.round((seeker.rd - 50) * 0.4)));
  return baseWindow + rdBonus;
}

function makeBucketKey(seeker: Pick<SeekEntry, 'baseSeconds' | 'incrementSeconds' | 'rated' | 'variant'>): string {
  return `${seeker.baseSeconds}|${seeker.incrementSeconds}|${seeker.rated ? '1' : '0'}|${seeker.variant}`;
}

function isSamePlayer(a: SeekEntry, b: SeekEntry): boolean {
  if (a.id === b.id) return true;
  if (a.playerId && b.playerId && a.playerId === b.playerId) return true;
  return false;
}

function isRecentOpponentBlocked(a: SeekEntry, b: SeekEntry, nowMs: number): boolean {
  const matchesA =
    Boolean(a.lastOpponentId) &&
    (a.lastOpponentId === b.playerId || a.lastOpponentId === b.id);
  if (matchesA) {
    const refTime = a.lastMatchAt ?? a.queuedAt;
    if (nowMs - refTime < RECENT_OPPONENT_COOLDOWN_MS) {
      return true;
    }
  }

  const matchesB =
    Boolean(b.lastOpponentId) &&
    (b.lastOpponentId === a.playerId || b.lastOpponentId === a.id);
  if (matchesB) {
    const refTime = b.lastMatchAt ?? b.queuedAt;
    if (nowMs - refTime < RECENT_OPPONENT_COOLDOWN_MS) {
      return true;
    }
  }

  return false;
}

function assignColors(a: SeekEntry, b: SeekEntry): { white: SeekEntry; black: SeekEntry } {
  if (a.colorBalance < b.colorBalance) {
    return { white: a, black: b };
  }
  if (b.colorBalance < a.colorBalance) {
    return { white: b, black: a };
  }

  // Deterministic tie-break using socket IDs (50/50 fair across random UUIDs in production)
  const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const first = a.id < b.id ? a : b;
  const second = first === a ? b : a;
  return (hash & 1) === 0 ? { white: first, black: second } : { white: second, black: first };
}

/**
 * Pure matchmaking pairing solver.
 *
 * - Buckets seekers strictly by `(baseSeconds, incrementSeconds, rated, variant)`.
 * - Requires both seekers' dynamic rating windows to cover their rating difference.
 * - Rejects self-pairings and recent opponents within 15 seconds.
 * - Greedily pairs closest-rated compatible opponents (breaking ties by longest wait).
 * - Assigns White to the player with the lower `colorBalance` to keep colors balanced over time.
 */
export function findBestMatchPairs(seekers: SeekEntry[], nowMs: number): MatchedPair[] {
  if (seekers.length < 2) return [];

  const buckets = new Map<string, SeekEntry[]>();
  for (const seeker of seekers) {
    const key = makeBucketKey(seeker);
    const list = buckets.get(key);
    if (list) {
      list.push(seeker);
    } else {
      buckets.set(key, [seeker]);
    }
  }

  const matchedPairs: MatchedPair[] = [];

  for (const [bucketKey, group] of buckets) {
    if (group.length < 2) continue;

    const windows = group.map((s) => computeSeekRatingWindow(s, nowMs));
    interface CandidateEdge {
      i: number;
      j: number;
      ratingDiff: number;
      earliestQueue: number;
      queueSum: number;
    }

    const candidates: CandidateEdge[] = [];
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (isSamePlayer(a, b)) continue;
        if (isRecentOpponentBlocked(a, b, nowMs)) continue;

        const ratingDiff = Math.abs(a.rating - b.rating);
        const allowedWindow = Math.min(windows[i], windows[j]);
        if (ratingDiff > allowedWindow) continue;

        candidates.push({
          i,
          j,
          ratingDiff,
          earliestQueue: Math.min(a.queuedAt, b.queuedAt),
          queueSum: a.queuedAt + b.queuedAt,
        });
      }
    }

    candidates.sort((c1, c2) => {
      if (c1.ratingDiff !== c2.ratingDiff) return c1.ratingDiff - c2.ratingDiff;
      if (c1.earliestQueue !== c2.earliestQueue) return c1.earliestQueue - c2.earliestQueue;
      if (c1.queueSum !== c2.queueSum) return c1.queueSum - c2.queueSum;
      const id1 = group[c1.i].id;
      const id2 = group[c2.i].id;
      return id1 < id2 ? -1 : id1 > id2 ? 1 : 0;
    });

    const used = new Set<number>();
    for (const edge of candidates) {
      if (used.has(edge.i) || used.has(edge.j)) continue;
      used.add(edge.i);
      used.add(edge.j);
      const { white, black } = assignColors(group[edge.i], group[edge.j]);
      matchedPairs.push({
        white,
        black,
        ratingDiff: edge.ratingDiff,
        bucketKey,
      });
    }
  }

  return matchedPairs;
}

/* -------------------------------------------------------------------------- */
/* Browser WebSocket Matchmaking Client                                       */
/* -------------------------------------------------------------------------- */

export type MatchmakingStatus =
  | 'connecting'
  | 'searching'
  | 'matched'
  | 'cancelled'
  | 'error';

export interface MatchmakingStatusInfo {
  queueSize?: number;
  speedBucket?: MatchmakingSpeedBucket;
  message?: string;
}

export interface SeekRequest {
  baseSeconds: number;
  incrementSeconds: number;
  rated: boolean;
  variant?: MatchmakingVariant;
  playerName?: string;
  rating?: number;
  rd?: number;
  colorBalance?: number;
  lastOpponentId?: string | null;
}

export interface MatchFoundPayload {
  roomCode: string;
  seatColor: 'w' | 'b';
  seatToken: string;
  opponentName: string;
  opponentElo: number;
  baseSeconds: number;
  incrementSeconds: number;
  variant: MatchmakingVariant;
  rated?: boolean;
  initialFen?: string;
}

export interface MatchmakingClientCallbacks {
  onStatus: (status: MatchmakingStatus, info?: MatchmakingStatusInfo) => void;
  onMatched: (payload: MatchFoundPayload) => void;
}

interface BrowserWebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
  addEventListener(type: 'close', listener: (event: { code?: number; reason?: string }) => void): void;
}

interface BrowserWebSocketCtor {
  readonly OPEN: number;
  new (url: string): BrowserWebSocketLike;
}

interface BrowserEnvLike {
  location?: { protocol: string; host: string };
  sessionStorage?: { setItem(key: string, value: string): void };
  WebSocket?: BrowserWebSocketCtor;
}

const SEAT_STORAGE_PREFIX = 'eloquest_seat_';
const KEEPALIVE_PING_MS = 20_000;

function persistMatchedSeatToken(roomCode: string, seatToken: string): void {
  if (!roomCode || !seatToken) return;
  try {
    const env = globalThis as unknown as BrowserEnvLike;
    env.sessionStorage?.setItem(`${SEAT_STORAGE_PREFIX}${roomCode}`, seatToken);
  } catch {
    // Ignore restricted storage environments
  }
}

export class MatchmakingClient {
  private ws: BrowserWebSocketLike | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private callbacks: MatchmakingClientCallbacks;
  private settled = false;
  private activeBucket: MatchmakingSpeedBucket | null = null;

  constructor(callbacks: MatchmakingClientCallbacks) {
    this.callbacks = callbacks;
  }

  private cleanupSocket(closeCode?: number, closeReason?: string): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    const socket = this.ws;
    this.ws = null;
    if (socket && closeCode !== undefined) {
      try {
        socket.close(closeCode, closeReason);
      } catch {
        // Ignore already-closed sockets
      }
    }
  }

  startSeek(request: SeekRequest): void {
    // Tear down any previous seek silently before opening a fresh connection
    this.settled = true;
    this.cleanupSocket(1000, 'Restart seek');

    const env = globalThis as unknown as BrowserEnvLike;
    const WsCtor = env.WebSocket;
    const loc = env.location;
    if (!WsCtor || !loc) {
      this.callbacks.onStatus('error', { message: 'WebSocket matchmaking is unavailable in this environment.' });
      return;
    }

    const baseSeconds = Math.max(30, Math.min(3600, Math.round(request.baseSeconds)));
    const incrementSeconds = Math.max(0, Math.min(60, Math.round(request.incrementSeconds)));
    const variant: MatchmakingVariant = request.variant === 'chess960' ? 'chess960' : 'standard';
    const playerName = (request.playerName ?? 'Player').trim() || 'Player';
    const speedBucket = getSpeedBucket(baseSeconds);

    this.settled = false;
    this.activeBucket = speedBucket;
    this.callbacks.onStatus('connecting', { speedBucket });

    const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      bucket: speedBucket,
      baseSeconds: String(baseSeconds),
      name: playerName,
    });
    const wsUrl = `${protocol}//${loc.host}/api/matchmaking/ws?${params.toString()}`;

    try {
      const ws = new WsCtor(wsUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (this.ws !== ws || this.settled) return;
        const seekPayload: Record<string, unknown> = {
          type: 'seek',
          baseSeconds,
          incrementSeconds,
          rated: Boolean(request.rated),
          variant,
          playerName,
        };
        if (typeof request.rating === 'number' && Number.isFinite(request.rating)) {
          seekPayload.rating = Math.round(request.rating);
        }
        if (typeof request.rd === 'number' && Number.isFinite(request.rd)) {
          seekPayload.rd = Math.round(request.rd);
        }
        if (typeof request.colorBalance === 'number' && Number.isFinite(request.colorBalance)) {
          seekPayload.colorBalance = Math.round(request.colorBalance);
        }
        if (typeof request.lastOpponentId === 'string' && request.lastOpponentId.trim()) {
          seekPayload.lastOpponentId = request.lastOpponentId.trim();
        }

        ws.send(JSON.stringify(seekPayload));
        this.callbacks.onStatus('searching', { speedBucket });

        this.pingTimer = setInterval(() => {
          if (this.ws === ws && ws.readyState === WsCtor.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', t0: Date.now() }));
          }
        }, KEEPALIVE_PING_MS);
      });

      ws.addEventListener('message', (event) => {
        if (this.ws !== ws || this.settled) return;
        try {
          const parsed = JSON.parse(String(event.data)) as
            | { type: 'queued'; queueSize?: number; speedBucket?: MatchmakingSpeedBucket }
            | ({ type: 'matched' } & MatchFoundPayload)
            | { type: 'cancelled' }
            | { type: 'pong'; serverTime?: number; t0?: number }
            | { type: 'error'; message?: string };

          if (parsed.type === 'queued') {
            this.callbacks.onStatus('searching', {
              queueSize: parsed.queueSize,
              speedBucket: parsed.speedBucket ?? this.activeBucket ?? speedBucket,
            });
          } else if (parsed.type === 'matched') {
            this.settled = true;
            const payload: MatchFoundPayload = {
              roomCode: parsed.roomCode,
              seatColor: parsed.seatColor === 'b' ? 'b' : 'w',
              seatToken: parsed.seatToken,
              opponentName: parsed.opponentName,
              opponentElo: parsed.opponentElo,
              baseSeconds: parsed.baseSeconds,
              incrementSeconds: parsed.incrementSeconds,
              variant: parsed.variant === 'chess960' ? 'chess960' : 'standard',
              rated: parsed.rated,
              initialFen: parsed.initialFen,
            };
            persistMatchedSeatToken(payload.roomCode, payload.seatToken);
            this.cleanupSocket();
            this.callbacks.onStatus('matched', { speedBucket: this.activeBucket ?? speedBucket });
            this.callbacks.onMatched(payload);
          } else if (parsed.type === 'cancelled') {
            this.settled = true;
            this.cleanupSocket();
            this.callbacks.onStatus('cancelled', { speedBucket: this.activeBucket ?? speedBucket });
          } else if (parsed.type === 'error') {
            this.settled = true;
            this.cleanupSocket(1000, 'Error');
            this.callbacks.onStatus('error', {
              speedBucket: this.activeBucket ?? speedBucket,
              message: parsed.message ?? 'Matchmaking error.',
            });
          }
        } catch {
          // Ignore malformed server frame
        }
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws || this.settled) return;
        this.settled = true;
        this.cleanupSocket();
        this.callbacks.onStatus('error', {
          speedBucket: this.activeBucket ?? speedBucket,
          message: 'Matchmaking connection failed.',
        });
      });

      ws.addEventListener('close', (event) => {
        if (this.ws !== ws) return;
        this.cleanupSocket();
        if (!this.settled) {
          this.settled = true;
          this.callbacks.onStatus('error', {
            speedBucket: this.activeBucket ?? speedBucket,
            message: event.reason || 'Matchmaking connection closed unexpectedly.',
          });
        }
      });
    } catch {
      this.settled = true;
      this.cleanupSocket();
      this.callbacks.onStatus('error', {
        speedBucket,
        message: 'Could not open matchmaking WebSocket.',
      });
    }
  }

  cancelSeek(): void {
    if (this.settled && !this.ws) return;
    this.settled = true;
    const env = globalThis as unknown as BrowserEnvLike;
    const openState = env.WebSocket?.OPEN ?? 1;
    if (this.ws && this.ws.readyState === openState) {
      try {
        this.ws.send(JSON.stringify({ type: 'cancel' }));
      } catch {
        // Ignore send errors on closing socket
      }
    }
    this.cleanupSocket(1000, 'Seek cancelled');
    this.callbacks.onStatus('cancelled', {
      speedBucket: this.activeBucket ?? undefined,
    });
  }

  dispose(): void {
    this.settled = true;
    this.cleanupSocket(1000, 'Disposed');
  }
}
