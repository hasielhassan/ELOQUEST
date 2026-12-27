/**
 * Cloudflare-Native Matchmaking Queue Durable Object with WebSocket Hibernation.
 *
 * - Sharded by speed bucket (`bullet`, `blitz`, `rapid`) via `env.MATCHMAKING_QUEUE.getByName(bucket)`.
 * - Uses WebSocket Hibernation (`ctx.acceptWebSocket` + `serializeAttachment`) and in-memory
 *   seek matching with ZERO SQLite writes per tick/seek so `MatchRoom` retains the full D1/DO
 *   free-tier write budget.
 * - Schedules a 2500ms DO Alarm ONLY while active seekers > 0 (zero idle alarms).
 * - Initializes matched rooms on `env.MATCH_ROOM.getByName(code)` via internal `POST /init`
 *   with pre-assigned White/Black seat tokens derived from `colorBalance`.
 */

import { DurableObject } from 'cloudflare:workers';
import {
  computeSeekRatingWindow,
  findBestMatchPairs,
  getSpeedBucket,
  INITIAL_RATING_WINDOW,
  MAX_BASE_RATING_WINDOW,
  MAX_RD_WIDENING,
  RECENT_OPPONENT_COOLDOWN_MS,
  WINDOW_EXPANSION_INTERVAL_MS,
  WINDOW_EXPANSION_STEP,
  type MatchedPair,
  type MatchmakingSpeedBucket,
  type MatchmakingVariant,
  type SeekEntry,
} from '../src/core/cloud/MatchmakingClient';
import { generateRoomCode } from './crypto';
import type { InitializeRoomParams, InitializeRoomResult } from './match-room';
import { sanitizeDisplayName } from './validation';

export {
  computeSeekRatingWindow,
  findBestMatchPairs,
  getSpeedBucket,
  INITIAL_RATING_WINDOW,
  MAX_BASE_RATING_WINDOW,
  MAX_RD_WIDENING,
  RECENT_OPPONENT_COOLDOWN_MS,
  WINDOW_EXPANSION_INTERVAL_MS,
  WINDOW_EXPANSION_STEP,
  type MatchedPair,
  type MatchmakingSpeedBucket,
  type MatchmakingVariant,
  type SeekEntry,
};

interface QueueSocketAttachment {
  connectionId: string;
  authenticated: boolean;
  playerId: string | null;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  pvpRd: number;
  pvpGames: number;
  colorBalance: number;
  bulletElo: number;
  blitzElo: number;
  rapidElo: number;
  seek: SeekEntry | null;
}

interface ClientQueueMessage {
  type: 'seek' | 'cancel' | 'ping';
  baseSeconds?: number;
  incrementSeconds?: number;
  rated?: boolean;
  variant?: MatchmakingVariant;
  playerName?: string;
  rating?: number;
  rd?: number;
  colorBalance?: number;
  lastOpponentId?: string | null;
  t0?: number;
}

const MATCH_TICK_MS = 2500;
const SEEK_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_QUEUE_SOCKETS = 200;
const MAX_WS_MESSAGE_BYTES = 4096;

const KNIGHT_COMBINATIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 3],
  [2, 4],
  [3, 4],
];

/** Generates a standard Scharnagl Chess960 FEN (id 0..959, #518 = standard chess). */
function generateScharnaglChess960Fen(id: number): string {
  const n = ((Math.trunc(id) % 960) + 960) % 960;
  const rank: Array<string | null> = Array.from({ length: 8 }, () => null);

  const b1 = n % 4;
  rank[b1 * 2 + 1] = 'B';
  const n2 = Math.floor(n / 4);

  const b2 = n2 % 4;
  rank[b2 * 2] = 'B';
  const n3 = Math.floor(n2 / 4);

  const qIdx = n3 % 6;
  const n4 = Math.floor(n3 / 6);
  const emptyAfterBishops: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (rank[i] === null) emptyAfterBishops.push(i);
  }
  rank[emptyAfterBishops[qIdx]] = 'Q';

  const emptyAfterQueen: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (rank[i] === null) emptyAfterQueen.push(i);
  }
  const [k1, k2] = KNIGHT_COMBINATIONS[n4];
  rank[emptyAfterQueen[k1]] = 'N';
  rank[emptyAfterQueen[k2]] = 'N';

  const remaining: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (rank[i] === null) remaining.push(i);
  }
  rank[remaining[0]] = 'R';
  rank[remaining[1]] = 'K';
  rank[remaining[2]] = 'R';

  const whiteBack = rank.join('');
  return `${whiteBack.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${whiteBack} w KQkq - 0 1`;
}

function generateRandomChess960Fen(): string {
  const buf = new Uint16Array(1);
  crypto.getRandomValues(buf);
  return generateScharnaglChess960Fen(buf[0] % 960);
}

function formatTimeControlLabel(baseSeconds: number, incrementSeconds: number): string {
  if (baseSeconds <= 0) return 'Unlimited';
  const minutes = baseSeconds >= 60 ? Math.round(baseSeconds / 60) : baseSeconds / 60;
  return `${minutes}+${incrementSeconds}`;
}

export class MatchmakingQueue extends DurableObject<Env> {
  private readonly textEncoder = new TextEncoder();
  /** In-memory seek index hydrated from hibernated WebSocket attachments (zero SQLite writes). */
  private readonly activeSeeks = new Map<string, { ws: WebSocket; seek: SeekEntry }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  /** Rebuilds the in-memory seek map from hibernated WebSockets without touching SQLite. */
  private collectActiveSeekers(excludeWs?: WebSocket): Map<string, { ws: WebSocket; seek: SeekEntry }> {
    this.activeSeeks.clear();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      const att = ws.deserializeAttachment() as QueueSocketAttachment | null;
      if (att?.seek) {
        this.activeSeeks.set(att.seek.id, { ws, seek: att.seek });
      }
    }
    return this.activeSeeks;
  }

  private async syncAlarm(activeCount: number): Promise<void> {
    if (activeCount > 0) {
      await this.ctx.storage.setAlarm(Date.now() + MATCH_TICK_MS);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private clearSocketSeek(ws: WebSocket): void {
    const att = ws.deserializeAttachment() as QueueSocketAttachment | null;
    if (!att) return;
    if (att.seek) {
      this.activeSeeks.delete(att.seek.id);
      ws.serializeAttachment({ ...att, seek: null });
    }
  }

  private resolveAuthenticatedRating(att: QueueSocketAttachment, baseSeconds: number): number {
    const bucket = getSpeedBucket(baseSeconds);
    if (bucket === 'bullet' && Number.isFinite(att.bulletElo) && att.bulletElo > 0) {
      return att.bulletElo;
    }
    if (bucket === 'blitz' && Number.isFinite(att.blitzElo) && att.blitzElo > 0) {
      return att.blitzElo;
    }
    if (bucket === 'rapid' && Number.isFinite(att.rapidElo) && att.rapidElo > 0) {
      return att.rapidElo;
    }
    return att.pvpElo;
  }

  private async initializeMatchedRoom(
    white: SeekEntry,
    black: SeekEntry,
    whiteAtt: QueueSocketAttachment,
    blackAtt: QueueSocketAttachment,
  ): Promise<{
    roomCode: string;
    whiteSeatToken: string;
    blackSeatToken: string;
    initialFen?: string;
  } | null> {
    const initialFen =
      white.variant === 'chess960' ? generateRandomChess960Fen() : undefined;
    const timeControlLabel = formatTimeControlLabel(white.baseSeconds, white.incrementSeconds);

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateRoomCode(6);
      const stub = this.env.MATCH_ROOM.getByName(code);
      const initPayload: InitializeRoomParams = {
        roomCode: code,
        timeControlLabel,
        baseSeconds: white.baseSeconds,
        incrementSeconds: white.incrementSeconds,
        hostColorPref: 'w',
        rated: Boolean(white.rated && black.rated && whiteAtt.authenticated && blackAtt.authenticated),
        creatorDisplayName: white.displayName,
        creatorTag: whiteAtt.tag,
        variant: white.variant,
        initialFen,
        preAssignedSeats: {
          w: {
            authenticated: whiteAtt.authenticated,
            playerId: whiteAtt.playerId,
            displayName: white.displayName,
            tag: whiteAtt.tag,
            pvpElo: white.rating,
            pvpRd: white.rd,
            pvpGames: whiteAtt.pvpGames,
          },
          b: {
            authenticated: blackAtt.authenticated,
            playerId: blackAtt.playerId,
            displayName: black.displayName,
            tag: blackAtt.tag,
            pvpElo: black.rating,
            pvpRd: black.rd,
            pvpGames: blackAtt.pvpGames,
          },
        },
      };

      const response = await stub.fetch(
        new Request('https://match-room.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(initPayload),
        }),
      );

      if (!response.ok) {
        if (response.status === 409) continue;
        return null;
      }

      const data = (await response.json()) as InitializeRoomResult;
      if (data.created && data.whiteSeatToken && data.blackSeatToken) {
        return {
          roomCode: code,
          whiteSeatToken: data.whiteSeatToken,
          blackSeatToken: data.blackSeatToken,
          initialFen: data.room.initialFen,
        };
      }
    }

    return null;
  }

  private async runMatchCycle(): Promise<number> {
    const nowMs = Date.now();
    const entriesMap = this.collectActiveSeekers();

    // Evict stale seeks older than SEEK_TIMEOUT_MS
    for (const [id, { ws, seek }] of entriesMap) {
      if (nowMs - seek.queuedAt >= SEEK_TIMEOUT_MS) {
        this.clearSocketSeek(ws);
        entriesMap.delete(id);
        try {
          ws.send(
            JSON.stringify({
              type: 'error',
              message: 'No opponent found in time. Please try again.',
            }),
          );
          ws.close(1000, 'Seek expired');
        } catch {
          // Ignore closed socket
        }
      }
    }

    const seekers = Array.from(entriesMap.values(), (item) => item.seek);
    if (seekers.length < 2) {
      return seekers.length;
    }

    const pairs = findBestMatchPairs(seekers, nowMs);
    for (const pair of pairs) {
      const whiteEntry = entriesMap.get(pair.white.id);
      const blackEntry = entriesMap.get(pair.black.id);
      if (!whiteEntry || !blackEntry) continue;

      const whiteAtt = whiteEntry.ws.deserializeAttachment() as QueueSocketAttachment | null;
      const blackAtt = blackEntry.ws.deserializeAttachment() as QueueSocketAttachment | null;
      if (!whiteAtt || !blackAtt) continue;

      const initialized = await this.initializeMatchedRoom(
        pair.white,
        pair.black,
        whiteAtt,
        blackAtt,
      );
      if (!initialized) continue;

      this.clearSocketSeek(whiteEntry.ws);
      this.clearSocketSeek(blackEntry.ws);
      entriesMap.delete(pair.white.id);
      entriesMap.delete(pair.black.id);

      const whiteFrame = JSON.stringify({
        type: 'matched',
        roomCode: initialized.roomCode,
        seatColor: 'w',
        seatToken: initialized.whiteSeatToken,
        opponentName: pair.black.displayName,
        opponentElo: pair.black.rating,
        baseSeconds: pair.white.baseSeconds,
        incrementSeconds: pair.white.incrementSeconds,
        variant: pair.white.variant,
        rated: pair.white.rated,
        initialFen: initialized.initialFen,
      });

      const blackFrame = JSON.stringify({
        type: 'matched',
        roomCode: initialized.roomCode,
        seatColor: 'b',
        seatToken: initialized.blackSeatToken,
        opponentName: pair.white.displayName,
        opponentElo: pair.white.rating,
        baseSeconds: pair.black.baseSeconds,
        incrementSeconds: pair.black.incrementSeconds,
        variant: pair.black.variant,
        rated: pair.black.rated,
        initialFen: initialized.initialFen,
      });

      try {
        whiteEntry.ws.send(whiteFrame);
        whiteEntry.ws.close(1000, 'Matched');
      } catch {
        // Ignore broken socket
      }

      try {
        blackEntry.ws.send(blackFrame);
        blackEntry.ws.close(1000, 'Matched');
      } catch {
        // Ignore broken socket
      }
    }

    return entriesMap.size;
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }

    if (this.ctx.getWebSockets().length >= MAX_QUEUE_SOCKETS) {
      return new Response('Matchmaking queue busy', { status: 429 });
    }

    const authenticated = request.headers.get('X-Eq-Authenticated') === '1';
    const playerId = authenticated ? request.headers.get('X-Eq-Player-Id') : null;
    const displayName = sanitizeDisplayName(request.headers.get('X-Eq-Display-Name'));
    const tag = authenticated ? request.headers.get('X-Eq-Tag') : null;
    const pvpElo = Number(request.headers.get('X-Eq-Pvp-Elo') || 1200);
    const pvpRd = Number(request.headers.get('X-Eq-Pvp-Rd') || 240);
    const pvpGames = Number(request.headers.get('X-Eq-Pvp-Games') || 0);
    const colorBalance = Number(request.headers.get('X-Eq-Color-Balance') || 0);
    const bulletElo = Number(request.headers.get('X-Eq-Bullet-Elo') || pvpElo);
    const blitzElo = Number(request.headers.get('X-Eq-Blitz-Elo') || pvpElo);
    const rapidElo = Number(request.headers.get('X-Eq-Rapid-Elo') || pvpElo);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    const attachment: QueueSocketAttachment = {
      connectionId: crypto.randomUUID(),
      authenticated,
      playerId,
      displayName,
      tag,
      pvpElo: Number.isFinite(pvpElo) ? Math.round(pvpElo) : 1200,
      pvpRd: Number.isFinite(pvpRd) ? Math.round(pvpRd) : 240,
      pvpGames: Number.isFinite(pvpGames) ? Math.max(0, Math.round(pvpGames)) : 0,
      colorBalance: Number.isFinite(colorBalance) ? Math.round(colorBalance) : 0,
      bulletElo: Number.isFinite(bulletElo) ? Math.round(bulletElo) : 1200,
      blitzElo: Number.isFinite(blitzElo) ? Math.round(blitzElo) : 1200,
      rapidElo: Number.isFinite(rapidElo) ? Math.round(rapidElo) : 1200,
      seek: null,
    };
    server.serializeAttachment(attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (
      message.length > MAX_WS_MESSAGE_BYTES ||
      this.textEncoder.encode(message).byteLength > MAX_WS_MESSAGE_BYTES
    ) {
      ws.send(JSON.stringify({ type: 'error', message: 'Message exceeds maximum size.' }));
      return;
    }

    const att = ws.deserializeAttachment() as QueueSocketAttachment | null;
    if (!att) return;

    let payload: ClientQueueMessage;
    try {
      payload = JSON.parse(message) as ClientQueueMessage;
    } catch {
      return;
    }

    if (payload.type === 'ping') {
      const pong: { type: 'pong'; serverTime: number; t0?: number } = {
        type: 'pong',
        serverTime: Date.now(),
      };
      if (typeof payload.t0 === 'number' && Number.isFinite(payload.t0)) {
        pong.t0 = payload.t0;
      }
      ws.send(JSON.stringify(pong));
      return;
    }

    if (payload.type === 'cancel') {
      this.clearSocketSeek(ws);
      try {
        ws.send(JSON.stringify({ type: 'cancelled' }));
        ws.close(1000, 'Seek cancelled');
      } catch {
        // Ignore
      }
      const remaining = this.collectActiveSeekers(ws).size;
      await this.syncAlarm(remaining);
      return;
    }

    if (payload.type === 'seek') {
      const baseSeconds = Math.max(
        30,
        Math.min(3600, Math.round(Number(payload.baseSeconds ?? 300))),
      );
      const incrementSeconds = Math.max(
        0,
        Math.min(60, Math.round(Number(payload.incrementSeconds ?? 0))),
      );
      const variant: MatchmakingVariant =
        payload.variant === 'chess960' ? 'chess960' : 'standard';
      const rated = Boolean(payload.rated && att.authenticated);

      const displayName = att.authenticated
        ? att.displayName
        : sanitizeDisplayName(payload.playerName ?? att.displayName);

      const rating = att.authenticated
        ? this.resolveAuthenticatedRating(att, baseSeconds)
        : Math.max(
            400,
            Math.min(2800, Math.round(Number(payload.rating ?? att.pvpElo ?? 1200))),
          );

      const rd = att.authenticated
        ? Math.max(45, Math.min(350, att.pvpRd))
        : Math.max(45, Math.min(350, Math.round(Number(payload.rd ?? att.pvpRd ?? 240))));

      const colorBalance = att.authenticated
        ? att.colorBalance
        : Math.max(-20, Math.min(20, Math.round(Number(payload.colorBalance ?? 0))));

      const lastOpponentId =
        typeof payload.lastOpponentId === 'string' && payload.lastOpponentId.trim().length > 0
          ? payload.lastOpponentId.trim().slice(0, 64)
          : null;

      const seek: SeekEntry = {
        id: att.connectionId,
        playerId: att.playerId,
        displayName,
        tag: att.tag,
        authenticated: att.authenticated,
        rating,
        rd,
        colorBalance,
        baseSeconds,
        incrementSeconds,
        rated,
        variant,
        queuedAt: Date.now(),
        lastOpponentId,
      };

      ws.serializeAttachment({ ...att, displayName, seek });
      const speedBucket = getSpeedBucket(baseSeconds);

      const remainingBefore = this.collectActiveSeekers().size;
      try {
        ws.send(
          JSON.stringify({
            type: 'queued',
            speedBucket,
            queueSize: remainingBefore,
          }),
        );
      } catch {
        // Ignore broken socket
      }

      const remainingAfter = await this.runMatchCycle();
      await this.syncAlarm(remainingAfter);
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.clearSocketSeek(ws);
    const remaining = this.collectActiveSeekers(ws).size;
    await this.syncAlarm(remaining);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.clearSocketSeek(ws);
    const remaining = this.collectActiveSeekers(ws).size;
    await this.syncAlarm(remaining);
  }

  override async alarm(): Promise<void> {
    const remaining = await this.runMatchCycle();
    await this.syncAlarm(remaining);
  }
}
