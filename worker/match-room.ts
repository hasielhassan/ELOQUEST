/**
 * Authoritative Real-Time Chess Match Durable Object with SQLite Storage & WebSocket Hibernation.
 *
 * - One Durable Object instance per room code (e.g., `K7M9Q2`).
 * - Validates every move server-side with ChessRules (chess.js) so illegal moves are impossible.
 * - Enforces authoritative server-side Fischer clocks and handles timeouts via DO Alarms.
 * - Uses WebSocket Hibernation (`acceptWebSocket` + `serializeAttachment`) to stay within Cloudflare Free Tier.
 * - Never exposes player IP addresses to opponents.
 * - Atomically updates both players' server-verified PvP Elo in Cloudflare D1 upon rated game completion.
 */

import { DurableObject } from 'cloudflare:workers';
import { ChessRules, STARTING_FEN } from '../src/core/chess/ChessRules';
import {
  applyFogOfWarMove,
  redactFenForFogOfWar,
  redactFenForFogSpectator,
} from '../src/core/chess/FogOfWar';
import type { PieceColor, PromotionPiece } from '../src/core/storage/types';
import {
  DEFAULT_GLICKO2_VOLATILITY,
  updateSingleMatchGlicko2,
} from '../src/core/training/Glicko2';
import { generateRandomBase64Url, timingSafeEqualStrings } from './crypto';
import { sanitizeDisplayName } from './validation';

export type MatchVariant = 'standard' | 'chess960' | 'fog_of_war';

function appendSanToPgn(existingPgn: string, ply: number, san: string): string {
  const moveNumber = Math.ceil(ply / 2);
  const token = ply % 2 === 1 ? `${moveNumber}. ${san}` : san;
  return existingPgn ? `${existingPgn} ${token}` : token;
}

export interface SeatInfo {
  seatToken: string;
  authenticated: boolean;
  playerId: string | null;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  pvpRd: number;
  pvpGames: number;
  connected: boolean;
  disconnectedAt?: number | null;
}

export interface PreAssignedSeatInput {
  authenticated: boolean;
  playerId: string | null;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  pvpRd: number;
  pvpGames?: number;
}

export interface InitializeRoomParams {
  roomCode: string;
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  hostColorPref: 'w' | 'b' | 'random';
  rated: boolean;
  creatorDisplayName: string;
  creatorTag: string | null;
  variant?: MatchVariant;
  initialFen?: string;
  preAssignedSeats?: {
    w: PreAssignedSeatInput;
    b: PreAssignedSeatInput;
  };
}

export interface OnlineMoveEntry {
  ply: number;
  uci: string;
  san: string;
  fenAfter: string;
  whiteMs: number;
  blackMs: number;
  playedAt: number;
}

export interface RatingUpdateSummary {
  whiteDelta: number;
  blackDelta: number;
  whiteNewElo: number;
  blackNewElo: number;
}

export interface RoomState {
  roomCode: string;
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  hostColorPref: 'w' | 'b' | 'random';
  variant?: MatchVariant;
  initialFen?: string;
  ratedRequested: boolean;
  ratedActive: boolean;
  status: 'waiting' | 'active' | 'finished';
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  fen: string;
  pgn: string;
  turn: PieceColor;
  whiteMs: number;
  blackMs: number;
  turnStartedAt: number | null;
  lagBankMs?: {
    w: number;
    b: number;
  };
  seats: {
    w: SeatInfo | null;
    b: SeatInfo | null;
  };
  moves: OnlineMoveEntry[];
  drawOfferBy: PieceColor | null;
  rematchVotes: PieceColor[];
  winner: PieceColor | null;
  result: 'white' | 'black' | 'draw' | 'aborted' | null;
  termination: string | null;
  ratingUpdate: RatingUpdateSummary | null;
  ratedRecorded: boolean;
}

export interface PublicSeatView {
  authenticated: boolean;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  connected: boolean;
  disconnectedAt?: number | null;
}

export interface RoomInfoDto {
  roomCode: string;
  status: RoomState['status'];
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  variant: MatchVariant;
  initialFen: string;
  ratedRequested: boolean;
  ratedActive: boolean;
  white: PublicSeatView | null;
  black: PublicSeatView | null;
  movesCount: number;
}

export type InitializeRoomResult =
  | {
      created: true;
      room: RoomInfoDto;
      whiteSeatToken?: string;
      blackSeatToken?: string;
    }
  | { created: false; alreadyExists?: true; error?: string };

interface VerifiedCallerIdentity {
  authenticated: boolean;
  playerId: string | null;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  pvpRd: number;
  pvpGames: number;
}

interface WsAttachment extends VerifiedCallerIdentity {
  role: 'w' | 'b' | 'spectator';
  seatToken: string | null;
  connectionId: string;
  pendingReclaim?: boolean;
  rttMs?: number;
}

interface ClientWsMessage {
  type:
    | 'auth'
    | 'move'
    | 'resign'
    | 'offer_draw'
    | 'accept_draw'
    | 'decline_draw'
    | 'claim_timeout'
    | 'request_rematch'
    | 'ping';
  seatToken?: string;
  from?: string;
  to?: string;
  promotion?: PromotionPiece;
  t0?: number;
  rttMs?: number;
}

const WAITING_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes
const FINISHED_EXPIRY_MS = 60 * 60 * 1000; // 1 hour
const ACTIVE_ABANDONED_EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours
const FIRST_MOVE_ABORT_MS = 30_000; // 30 seconds for first 2 plies in timed matches
const DISCONNECT_ABANDON_MS = 60_000; // 60 seconds disconnected -> abandonment claimable

const MAX_LAG_BANK_MS = 8_000;
const MAX_LAG_CREDIT_PER_MOVE_MS = 400;

const MAX_SOCKETS_PER_ROOM = 24; // 2 players + up to 22 spectators
const MAX_SPECTATORS_PER_ROOM = 22;
const MAX_WS_MESSAGE_BYTES = 4096;
const WS_RATE_LIMIT_WINDOW_MS = 10_000;
const WS_RATE_LIMIT_MAX_MESSAGES = 35;

const MIN_RATED_PLIES = 8;
const MAX_RATED_GAMES_PER_PAIR_24H = 3;
const PAIR_RATE_WINDOW_MS = 24 * 60 * 60 * 1000;

const PVP_GLICKO_BOUNDS = {
  minRating: 400,
  maxRating: 2800,
  minRd: 45,
  maxRd: 350,
  minVolatility: 0.03,
  maxVolatility: 0.15,
};

type SpeedPoolColumn = 'bullet_elo' | 'blitz_elo' | 'rapid_elo';

interface PlayerRatingRow {
  pvp_elo: number;
  pvp_rd: number;
  pvp_vol?: number | null;
  pvp_games: number;
  color_balance?: number | null;
  bullet_elo?: number | null;
  blitz_elo?: number | null;
  rapid_elo?: number | null;
}

function getSpeedPoolColumn(baseSeconds: number): SpeedPoolColumn {
  if (baseSeconds > 0 && baseSeconds < 180) return 'bullet_elo';
  if (baseSeconds >= 180 && baseSeconds < 600) return 'blitz_elo';
  return 'rapid_elo';
}

function validateInitialFen(
  initialFen?: string,
): { ok: true; fen: string; turn: PieceColor } | { ok: false; error: string } {
  if (!initialFen || !initialFen.trim()) {
    return { ok: true, fen: STARTING_FEN, turn: 'w' };
  }
  const trimmed = initialFen.trim();
  if (trimmed.length > 128) {
    return { ok: false, error: 'Initial FEN exceeds maximum length.' };
  }
  const validator = new ChessRules();
  if (!validator.loadFen(trimmed)) {
    return { ok: false, error: 'Invalid initial FEN.' };
  }
  return { ok: true, fen: validator.fen(), turn: validator.turn() };
}

export class MatchRoom extends DurableObject<Env> {
  private readonly rateLimits = new Map<string, { count: number; windowStartMs: number }>();
  private readonly lagCompMs = new Map<PieceColor, number>();
  private readonly textEncoder = new TextEncoder();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  /** Lazily initializes SQLite storage only when a room is legitimately created. */
  private ensureSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_json TEXT NOT NULL
      )
    `);
  }

  private loadState(): RoomState | null {
    try {
      const rows = this.ctx.storage.sql
        .exec<{ state_json: string }>('SELECT state_json FROM room_state WHERE id = 1')
        .toArray();
      if (rows.length === 0) return null;
      return JSON.parse(rows[0].state_json) as RoomState;
    } catch {
      // Uninitialized room (table does not exist yet) or malformed JSON
      return null;
    }
  }

  private saveState(state: RoomState): void {
    state.updatedAt = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO room_state (id, state_json) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json`,
      JSON.stringify(state),
    );
  }

  private checkSocketRateLimit(connectionId: string, nowMs: number): boolean {
    const entry = this.rateLimits.get(connectionId);
    if (!entry || nowMs - entry.windowStartMs >= WS_RATE_LIMIT_WINDOW_MS) {
      this.rateLimits.set(connectionId, { count: 1, windowStartMs: nowMs });
      if (this.rateLimits.size > 64) {
        for (const [id, rec] of this.rateLimits) {
          if (nowMs - rec.windowStartMs >= WS_RATE_LIMIT_WINDOW_MS) {
            this.rateLimits.delete(id);
          }
        }
      }
      return true;
    }
    entry.count += 1;
    return entry.count <= WS_RATE_LIMIT_MAX_MESSAGES;
  }

  private countSpectators(): number {
    let spectators = 0;
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment() as WsAttachment | null;
      if (!att || att.role === 'spectator') {
        spectators += 1;
      }
    }
    return spectators;
  }

  private claimOpenSeat(
    state: RoomState,
    caller: VerifiedCallerIdentity,
  ): { role: 'w' | 'b' | 'spectator'; seatToken: string | null } {
    if (state.status !== 'waiting') {
      return { role: 'spectator', seatToken: null };
    }

    const newSeat: SeatInfo = {
      seatToken: generateRandomBase64Url(18),
      authenticated: caller.authenticated,
      playerId: caller.playerId,
      displayName: caller.displayName,
      tag: caller.tag,
      pvpElo: caller.pvpElo,
      pvpRd: caller.pvpRd,
      pvpGames: caller.pvpGames,
      connected: true,
      disconnectedAt: null,
    };

    let assignedRole: 'w' | 'b' | 'spectator' = 'spectator';
    let assignedToken: string | null = null;

    if (!state.seats.w && !state.seats.b) {
      const firstColor: PieceColor =
        state.hostColorPref === 'w'
          ? 'w'
          : state.hostColorPref === 'b'
            ? 'b'
            : (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 0
              ? 'w'
              : 'b';
      state.seats[firstColor] = newSeat;
      assignedRole = firstColor;
      assignedToken = newSeat.seatToken;
    } else if (!state.seats.w) {
      state.seats.w = newSeat;
      assignedRole = 'w';
      assignedToken = newSeat.seatToken;
    } else if (!state.seats.b) {
      state.seats.b = newSeat;
      assignedRole = 'b';
      assignedToken = newSeat.seatToken;
    }

    // Start the match as soon as both seats are occupied
    this.maybeActivateMatch(state, Date.now());

    return { role: assignedRole, seatToken: assignedToken };
  }

  private maybeActivateMatch(state: RoomState, nowMs = Date.now()): void {
    if (
      state.status === 'waiting' &&
      state.seats.w &&
      state.seats.b &&
      state.seats.w.connected &&
      state.seats.b.connected
    ) {
      state.status = 'active';
      state.startedAt = nowMs;
      state.turnStartedAt = nowMs;
      state.lagBankMs = { w: MAX_LAG_BANK_MS, b: MAX_LAG_BANK_MS };
      state.ratedActive = Boolean(
        state.ratedRequested &&
          state.variant !== 'fog_of_war' &&
          state.seats.w.authenticated &&
          state.seats.b.authenticated &&
          state.seats.w.playerId &&
          state.seats.b.playerId &&
          state.seats.w.playerId !== state.seats.b.playerId,
      );
    }
  }

  private toPublicSeat(seat: SeatInfo | null): PublicSeatView | null {
    if (!seat) return null;
    return {
      authenticated: seat.authenticated,
      displayName: seat.displayName,
      tag: seat.tag,
      pvpElo: seat.pvpElo,
      connected: seat.connected,
      disconnectedAt: seat.disconnectedAt ?? null,
    };
  }

  private computeLiveClocks(state: RoomState, nowMs = Date.now()): {
    whiteMs: number;
    blackMs: number;
  } {
    if (
      state.status !== 'active' ||
      state.baseSeconds <= 0 ||
      state.turnStartedAt === null ||
      state.moves.length === 0
    ) {
      // Clock begins ticking after White's first move (standard online chess grace)
      return { whiteMs: state.whiteMs, blackMs: state.blackMs };
    }

    const elapsed = Math.max(0, nowMs - state.turnStartedAt);
    if (state.turn === 'w') {
      return { whiteMs: Math.max(0, state.whiteMs - elapsed), blackMs: state.blackMs };
    }
    return { whiteMs: state.whiteMs, blackMs: Math.max(0, state.blackMs - elapsed) };
  }

  private async scheduleNextAlarm(state: RoomState): Promise<void> {
    const nowMs = Date.now();
    if (state.status === 'waiting') {
      await this.ctx.storage.setAlarm(nowMs + WAITING_EXPIRY_MS);
      return;
    }
    if (state.status === 'finished') {
      await this.ctx.storage.setAlarm(nowMs + FINISHED_EXPIRY_MS);
      return;
    }

    const deadlines: number[] = [];
    if (state.status === 'active' && state.baseSeconds > 0) {
      // First-move auto-abort alarm (30s) when fewer than 2 plies have been played
      if (state.moves.length < 2) {
        const anchor = state.turnStartedAt ?? state.startedAt ?? state.updatedAt;
        deadlines.push(anchor + FIRST_MOVE_ABORT_MS + 100);
      }

      // Active clock flag alarm with small grace for bounded lag compensation
      if (state.moves.length > 0) {
        const clocks = this.computeLiveClocks(state, nowMs);
        const remaining = state.turn === 'w' ? clocks.whiteMs : clocks.blackMs;
        deadlines.push(nowMs + Math.max(500, remaining + MAX_LAG_CREDIT_PER_MOVE_MS + 50));
      }

      // Disconnect abandonment alarm (60s) when a seat is offline during a timed match
      for (const seat of [state.seats.w, state.seats.b]) {
        if (seat && !seat.connected && typeof seat.disconnectedAt === 'number') {
          deadlines.push(seat.disconnectedAt + DISCONNECT_ABANDON_MS + 250);
        }
      }
    }

    const remainingAbandonedMs = Math.max(
      60_000,
      ACTIVE_ABANDONED_EXPIRY_MS - Math.max(0, nowMs - state.updatedAt),
    );
    deadlines.push(nowMs + remainingAbandonedMs);

    const earliest = Math.min(...deadlines);
    await this.ctx.storage.setAlarm(Math.max(nowMs + 250, earliest));
  }

  private refreshConnectedFlags(
    state: RoomState,
    nowMs = Date.now(),
    excludeWs?: WebSocket,
  ): void {
    const sockets = this.ctx.getWebSockets();
    let whiteConnected = false;
    let blackConnected = false;
    for (const ws of sockets) {
      if (excludeWs && ws === excludeWs) continue;
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.role === 'w') whiteConnected = true;
      if (att?.role === 'b') blackConnected = true;
    }
    if (state.seats.w) {
      if (whiteConnected) {
        state.seats.w.connected = true;
        state.seats.w.disconnectedAt = null;
      } else {
        if (state.seats.w.connected || state.seats.w.disconnectedAt == null) {
          state.seats.w.disconnectedAt = nowMs;
        }
        state.seats.w.connected = false;
      }
    }
    if (state.seats.b) {
      if (blackConnected) {
        state.seats.b.connected = true;
        state.seats.b.disconnectedAt = null;
      } else {
        if (state.seats.b.connected || state.seats.b.disconnectedAt == null) {
          state.seats.b.disconnectedAt = nowMs;
        }
        state.seats.b.connected = false;
      }
    }
  }

  private buildSnapshotPayload(
    state: RoomState,
    viewerRole: 'w' | 'b' | 'spectator',
    viewerSeatToken: string | null,
    nowMs = Date.now(),
  ) {
    const clocks = this.computeLiveClocks(state, nowMs);
    const variant: MatchVariant = state.variant ?? 'standard';
    const isRedactedFog = variant === 'fog_of_war' && state.status !== 'finished';

    const rawInitialFen = state.initialFen ?? STARTING_FEN;
    let viewerFen = state.fen;
    let viewerInitialFen = rawInitialFen;
    let viewerPgn = state.pgn;
    let viewerMoves: OnlineMoveEntry[] = state.moves;

    if (isRedactedFog) {
      if (viewerRole === 'w' || viewerRole === 'b') {
        viewerFen = redactFenForFogOfWar(state.fen, viewerRole);
        viewerInitialFen = redactFenForFogOfWar(rawInitialFen, viewerRole);
        // Withhold opponent moves & full PGN until game over; expose only viewer's own redacted latest move
        let ownLatestMove: OnlineMoveEntry | null = null;
        for (let i = state.moves.length - 1; i >= 0; i--) {
          const moveColor: PieceColor = state.moves[i].ply % 2 === 1 ? 'w' : 'b';
          if (moveColor === viewerRole) {
            ownLatestMove = {
              ...state.moves[i],
              fenAfter: redactFenForFogOfWar(state.moves[i].fenAfter, viewerRole),
            };
            break;
          }
        }
        viewerMoves = ownLatestMove ? [ownLatestMove] : [];
      } else {
        // Spectators see a completely fogged board & empty move list until game finishes
        viewerFen = redactFenForFogSpectator(state.fen);
        viewerInitialFen = redactFenForFogSpectator(rawInitialFen);
        viewerMoves = [];
      }
      viewerPgn = '';
    }

    return {
      type: 'state',
      serverTime: nowMs,
      yourRole: viewerRole,
      seatToken: viewerSeatToken,
      room: {
        roomCode: state.roomCode,
        status: state.status,
        timeControlLabel: state.timeControlLabel,
        baseSeconds: state.baseSeconds,
        incrementSeconds: state.incrementSeconds,
        variant,
        initialFen: viewerInitialFen,
        ratedRequested: state.ratedRequested,
        ratedActive: state.ratedActive,
        fen: viewerFen,
        pgn: viewerPgn,
        turn: state.turn,
        whiteMs: clocks.whiteMs,
        blackMs: clocks.blackMs,
        turnStartedAt: state.turnStartedAt,
        clockRunning:
          state.status === 'active' && state.baseSeconds > 0 && state.moves.length > 0,
        white: this.toPublicSeat(state.seats.w),
        black: this.toPublicSeat(state.seats.b),
        moves: viewerMoves,
        movesCount: state.moves.length,
        drawOfferBy: state.drawOfferBy,
        rematchVotes: state.rematchVotes,
        winner: state.winner,
        result: state.result,
        termination: state.termination,
        ratingUpdate: state.ratingUpdate,
      },
    };
  }

  private broadcastState(state: RoomState, excludeWs?: WebSocket): void {
    const nowMs = Date.now();
    this.refreshConnectedFlags(state, nowMs, excludeWs);
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      const att = ws.deserializeAttachment() as WsAttachment | null;
      const role = att?.role ?? 'spectator';
      const token = att?.seatToken ?? null;
      try {
        ws.send(JSON.stringify(this.buildSnapshotPayload(state, role, token, nowMs)));
      } catch {
        // Ignore broken sockets; close event cleans them up
      }
    }
  }

  private broadcastMoveApplied(
    state: RoomState,
    move: OnlineMoveEntry,
    nowMs: number,
  ): void {
    // Fog of War requires per-seat server-side FEN/move redaction; never send a shared unredacted frame
    if ((state.variant ?? 'standard') === 'fog_of_war') {
      this.broadcastState(state);
      return;
    }

    const frame = JSON.stringify({
      type: 'move_applied',
      move,
      fen: state.fen,
      turn: state.turn,
      status: state.status,
      result: state.result,
      endReason: state.termination,
      moveCount: state.moves.length,
      whiteMs: state.whiteMs,
      blackMs: state.blackMs,
      turnStartedAt: state.turnStartedAt,
      serverTime: nowMs,
    });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(frame);
      } catch {
        // Ignore broken sockets; close event cleans them up
      }
    }
  }

  private async finalizeGame(
    state: RoomState,
    result: 'white' | 'black' | 'draw' | 'aborted',
    termination: string,
    nowMs = Date.now(),
  ): Promise<void> {
    if (state.status === 'finished') return;

    const clocks = this.computeLiveClocks(state, nowMs);
    state.whiteMs = clocks.whiteMs;
    state.blackMs = clocks.blackMs;
    state.status = 'finished';
    state.finishedAt = nowMs;
    state.turnStartedAt = null;
    state.drawOfferBy = null;
    state.result = result;
    state.winner = result === 'white' ? 'w' : result === 'black' ? 'b' : null;
    state.termination = termination;

    // Server-verified PvP rating update in D1 (with anti-win-trading guards):
    // Requires non-aborted result, ratedActive, distinct authenticated cloud players,
    // (>= 8 plies OR checkmate), and at most 3 rated games between the exact same pair in 24h.
    const white = state.seats.w;
    const black = state.seats.b;
    const sufficientGameLength =
      state.moves.length >= MIN_RATED_PLIES ||
      termination === 'checkmate' ||
      termination === 'king_capture';
    const eligibleForRating =
      result !== 'aborted' &&
      state.ratedActive &&
      !state.ratedRecorded &&
      sufficientGameLength &&
      Boolean(white?.authenticated && white.playerId) &&
      Boolean(black?.authenticated && black.playerId) &&
      white!.playerId !== black!.playerId;

    if (eligibleForRating && white?.playerId && black?.playerId) {
      try {
        const pairWindowStart = nowMs - PAIR_RATE_WINDOW_MS;
        const recentPairRow = await this.env.DB.prepare(
          `SELECT COUNT(*) AS count
           FROM pvp_matches
           WHERE rated = 1
             AND played_at >= ?
             AND (
               (white_player_id = ? AND black_player_id = ?)
               OR (white_player_id = ? AND black_player_id = ?)
             )`,
        )
          .bind(
            pairWindowStart,
            white.playerId,
            black.playerId,
            black.playerId,
            white.playerId,
          )
          .first<{ count: number }>();

        const pairRatedCount24h = recentPairRow?.count ?? 0;

        if (pairRatedCount24h < MAX_RATED_GAMES_PER_PAIR_24H) {
          const whiteRes: 'win' | 'draw' | 'loss' =
            result === 'white' ? 'win' : result === 'draw' ? 'draw' : 'loss';
          const blackRes: 'win' | 'draw' | 'loss' =
            result === 'black' ? 'win' : result === 'draw' ? 'draw' : 'loss';
          const whiteScore = result === 'white' ? 1 : result === 'draw' ? 0.5 : 0;
          const blackScore = result === 'black' ? 1 : result === 'draw' ? 0.5 : 0;

          const whiteRow = await this.env.DB.prepare(
            `SELECT pvp_elo, pvp_rd, pvp_vol, pvp_games, color_balance, bullet_elo, blitz_elo, rapid_elo
             FROM players WHERE id = ? LIMIT 1`,
          )
            .bind(white.playerId)
            .first<PlayerRatingRow>();
          const blackRow = await this.env.DB.prepare(
            `SELECT pvp_elo, pvp_rd, pvp_vol, pvp_games, color_balance, bullet_elo, blitz_elo, rapid_elo
             FROM players WHERE id = ? LIMIT 1`,
          )
            .bind(black.playerId)
            .first<PlayerRatingRow>();

          if (whiteRow && blackRow) {
            const whiteVol =
              typeof whiteRow.pvp_vol === 'number' &&
              Number.isFinite(whiteRow.pvp_vol) &&
              whiteRow.pvp_vol > 0
                ? whiteRow.pvp_vol
                : DEFAULT_GLICKO2_VOLATILITY;
            const blackVol =
              typeof blackRow.pvp_vol === 'number' &&
              Number.isFinite(blackRow.pvp_vol) &&
              blackRow.pvp_vol > 0
                ? blackRow.pvp_vol
                : DEFAULT_GLICKO2_VOLATILITY;

            const whiteNext = updateSingleMatchGlicko2(
              { rating: whiteRow.pvp_elo, rd: whiteRow.pvp_rd, volatility: whiteVol },
              { rating: blackRow.pvp_elo, rd: blackRow.pvp_rd },
              whiteScore,
              PVP_GLICKO_BOUNDS,
            );
            const blackNext = updateSingleMatchGlicko2(
              { rating: blackRow.pvp_elo, rd: blackRow.pvp_rd, volatility: blackVol },
              { rating: whiteRow.pvp_elo, rd: whiteRow.pvp_rd },
              blackScore,
              PVP_GLICKO_BOUNDS,
            );

            const whiteNewElo = Math.round(whiteNext.rating);
            const blackNewElo = Math.round(blackNext.rating);
            const whiteNewRd = Math.round(whiteNext.rd);
            const blackNewRd = Math.round(blackNext.rd);
            const whiteNewVol = Number(whiteNext.volatility.toFixed(6));
            const blackNewVol = Number(blackNext.volatility.toFixed(6));
            const whiteDelta = whiteNewElo - whiteRow.pvp_elo;
            const blackDelta = blackNewElo - blackRow.pvp_elo;

            const poolCol = getSpeedPoolColumn(state.baseSeconds);
            const whitePoolBefore =
              typeof whiteRow[poolCol] === 'number' && Number.isFinite(whiteRow[poolCol])
                ? whiteRow[poolCol]
                : 1200;
            const blackPoolBefore =
              typeof blackRow[poolCol] === 'number' && Number.isFinite(blackRow[poolCol])
                ? blackRow[poolCol]
                : 1200;

            const whitePoolNext = updateSingleMatchGlicko2(
              { rating: whitePoolBefore, rd: whiteRow.pvp_rd, volatility: whiteVol },
              { rating: blackPoolBefore, rd: blackRow.pvp_rd },
              whiteScore,
              PVP_GLICKO_BOUNDS,
            );
            const blackPoolNext = updateSingleMatchGlicko2(
              { rating: blackPoolBefore, rd: blackRow.pvp_rd, volatility: blackVol },
              { rating: whitePoolBefore, rd: whiteRow.pvp_rd },
              blackScore,
              PVP_GLICKO_BOUNDS,
            );
            const whitePoolAfter = Math.round(whitePoolNext.rating);
            const blackPoolAfter = Math.round(blackPoolNext.rating);

            const updatePlayerSql =
              poolCol === 'bullet_elo'
                ? `UPDATE players SET
                    pvp_elo = ?,
                    pvp_rd = ?,
                    pvp_vol = ?,
                    bullet_elo = ?,
                    color_balance = COALESCE(color_balance, 0) + ?,
                    pvp_games = pvp_games + 1,
                    pvp_wins = pvp_wins + ?,
                    pvp_draws = pvp_draws + ?,
                    pvp_losses = pvp_losses + ?,
                    last_active_at = ?
                  WHERE id = ?`
                : poolCol === 'blitz_elo'
                  ? `UPDATE players SET
                      pvp_elo = ?,
                      pvp_rd = ?,
                      pvp_vol = ?,
                      blitz_elo = ?,
                      color_balance = COALESCE(color_balance, 0) + ?,
                      pvp_games = pvp_games + 1,
                      pvp_wins = pvp_wins + ?,
                      pvp_draws = pvp_draws + ?,
                      pvp_losses = pvp_losses + ?,
                      last_active_at = ?
                    WHERE id = ?`
                  : `UPDATE players SET
                      pvp_elo = ?,
                      pvp_rd = ?,
                      pvp_vol = ?,
                      rapid_elo = ?,
                      color_balance = COALESCE(color_balance, 0) + ?,
                      pvp_games = pvp_games + 1,
                      pvp_wins = pvp_wins + ?,
                      pvp_draws = pvp_draws + ?,
                      pvp_losses = pvp_losses + ?,
                      last_active_at = ?
                    WHERE id = ?`;

            const matchId = crypto.randomUUID();
            await this.env.DB.batch([
              this.env.DB.prepare(updatePlayerSql).bind(
                whiteNewElo,
                whiteNewRd,
                whiteNewVol,
                whitePoolAfter,
                1,
                whiteRes === 'win' ? 1 : 0,
                whiteRes === 'draw' ? 1 : 0,
                whiteRes === 'loss' ? 1 : 0,
                nowMs,
                white.playerId,
              ),
              this.env.DB.prepare(updatePlayerSql).bind(
                blackNewElo,
                blackNewRd,
                blackNewVol,
                blackPoolAfter,
                -1,
                blackRes === 'win' ? 1 : 0,
                blackRes === 'draw' ? 1 : 0,
                blackRes === 'loss' ? 1 : 0,
                nowMs,
                black.playerId,
              ),
              this.env.DB.prepare(
                `INSERT INTO pvp_matches (
                  id, room_code, white_player_id, black_player_id,
                  result, termination, time_control, rated,
                  white_elo_before, white_elo_after, black_elo_before, black_elo_after,
                  moves_count, played_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
              ).bind(
                matchId,
                state.roomCode,
                white.playerId,
                black.playerId,
                result,
                termination,
                state.timeControlLabel,
                whiteRow.pvp_elo,
                whiteNewElo,
                blackRow.pvp_elo,
                blackNewElo,
                state.moves.length,
                nowMs,
              ),
            ]);

            white.pvpElo = whiteNewElo;
            white.pvpRd = whiteNewRd;
            white.pvpGames = whiteRow.pvp_games + 1;
            black.pvpElo = blackNewElo;
            black.pvpRd = blackNewRd;
            black.pvpGames = blackRow.pvp_games + 1;

            state.ratedRecorded = true;
            state.ratingUpdate = {
              whiteDelta,
              blackDelta,
              whiteNewElo,
              blackNewElo,
            };
          }
        }
      } catch (err) {
        console.error(
          JSON.stringify({
            message: 'pvp_rating_record_failed',
            roomCode: state.roomCode,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    }

    this.saveState(state);
    await this.scheduleNextAlarm(state);
    this.broadcastState(state);
  }

  /** RPC: Initializes a fresh multiplayer room, rejecting collisions with active/waiting rooms. */
  async initializeRoom(params: InitializeRoomParams): Promise<InitializeRoomResult> {
    const existing = this.loadState();
    if (
      existing &&
      (existing.status !== 'finished' || this.ctx.getWebSockets().length > 0)
    ) {
      return { created: false, alreadyExists: true };
    }

    const variant: MatchVariant =
      params.variant === 'chess960'
        ? 'chess960'
        : params.variant === 'fog_of_war'
          ? 'fog_of_war'
          : 'standard';
    const fenCheck = validateInitialFen(params.initialFen);
    if (!fenCheck.ok) {
      return { created: false, error: fenCheck.error };
    }

    this.ensureSchema();

    const nowMs = Date.now();
    const baseMs = params.baseSeconds * 1000;

    let preWhiteSeat: SeatInfo | null = null;
    let preBlackSeat: SeatInfo | null = null;
    if (params.preAssignedSeats) {
      const wIn = params.preAssignedSeats.w;
      const bIn = params.preAssignedSeats.b;
      preWhiteSeat = {
        seatToken: generateRandomBase64Url(18),
        authenticated: Boolean(wIn.authenticated),
        playerId: wIn.authenticated ? wIn.playerId : null,
        displayName: sanitizeDisplayName(wIn.displayName),
        tag: wIn.authenticated ? wIn.tag : null,
        pvpElo: Number.isFinite(wIn.pvpElo) ? Math.round(wIn.pvpElo) : 1200,
        pvpRd: Number.isFinite(wIn.pvpRd) ? Math.round(wIn.pvpRd) : 240,
        pvpGames: Number.isFinite(wIn.pvpGames) ? Math.max(0, Math.round(wIn.pvpGames ?? 0)) : 0,
        connected: false,
        disconnectedAt: null,
      };
      preBlackSeat = {
        seatToken: generateRandomBase64Url(18),
        authenticated: Boolean(bIn.authenticated),
        playerId: bIn.authenticated ? bIn.playerId : null,
        displayName: sanitizeDisplayName(bIn.displayName),
        tag: bIn.authenticated ? bIn.tag : null,
        pvpElo: Number.isFinite(bIn.pvpElo) ? Math.round(bIn.pvpElo) : 1200,
        pvpRd: Number.isFinite(bIn.pvpRd) ? Math.round(bIn.pvpRd) : 240,
        pvpGames: Number.isFinite(bIn.pvpGames) ? Math.max(0, Math.round(bIn.pvpGames ?? 0)) : 0,
        connected: false,
        disconnectedAt: null,
      };
    }

    const state: RoomState = {
      roomCode: params.roomCode,
      timeControlLabel: params.timeControlLabel,
      baseSeconds: params.baseSeconds,
      incrementSeconds: params.incrementSeconds,
      hostColorPref: params.hostColorPref,
      variant,
      initialFen: fenCheck.fen,
      ratedRequested: params.rated,
      ratedActive: false,
      status: 'waiting',
      createdAt: nowMs,
      updatedAt: nowMs,
      startedAt: null,
      finishedAt: null,
      fen: fenCheck.fen,
      pgn: '',
      turn: fenCheck.turn,
      whiteMs: baseMs,
      blackMs: baseMs,
      turnStartedAt: null,
      lagBankMs: { w: MAX_LAG_BANK_MS, b: MAX_LAG_BANK_MS },
      seats: { w: preWhiteSeat, b: preBlackSeat },
      moves: [],
      drawOfferBy: null,
      rematchVotes: [],
      winner: null,
      result: null,
      termination: null,
      ratingUpdate: null,
      ratedRecorded: false,
    };

    this.saveState(state);
    await this.scheduleNextAlarm(state);

    return {
      created: true,
      whiteSeatToken: preWhiteSeat?.seatToken,
      blackSeatToken: preBlackSeat?.seatToken,
      room: {
        roomCode: state.roomCode,
        status: state.status,
        timeControlLabel: state.timeControlLabel,
        baseSeconds: state.baseSeconds,
        incrementSeconds: state.incrementSeconds,
        variant,
        initialFen:
          variant === 'fog_of_war' ? redactFenForFogSpectator(fenCheck.fen) : fenCheck.fen,
        ratedRequested: state.ratedRequested,
        ratedActive: state.ratedActive,
        white: this.toPublicSeat(state.seats.w),
        black: this.toPublicSeat(state.seats.b),
        movesCount: 0,
      },
    };
  }

  /** RPC: Returns lightweight public room metadata for join preview. */
  async getRoomInfo(): Promise<RoomInfoDto | null> {
    const state = this.loadState();
    if (!state) return null;
    this.refreshConnectedFlags(state);
    const variant: MatchVariant = state.variant ?? 'standard';
    const rawInitialFen = state.initialFen ?? STARTING_FEN;
    const publicInitialFen =
      variant === 'fog_of_war' && state.status !== 'finished'
        ? redactFenForFogSpectator(rawInitialFen)
        : rawInitialFen;
    return {
      roomCode: state.roomCode,
      status: state.status,
      timeControlLabel: state.timeControlLabel,
      baseSeconds: state.baseSeconds,
      incrementSeconds: state.incrementSeconds,
      variant,
      initialFen: publicInitialFen,
      ratedRequested: state.ratedRequested,
      ratedActive: state.ratedActive,
      white: this.toPublicSeat(state.seats.w),
      black: this.toPublicSeat(state.seats.b),
      movesCount: state.moves.length,
    };
  }

  /** Handles internal `/init` POST (from MatchmakingQueue DO) and WebSocket upgrades forwarded from the Worker. */
  override async fetch(request: Request): Promise<Response> {
    const reqUrl = new URL(request.url);
    if (request.method === 'POST' && reqUrl.pathname === '/init') {
      try {
        const body = (await request.json()) as InitializeRoomParams;
        const result = await this.initializeRoom(body);
        if (!result.created) {
          return Response.json(result, { status: result.alreadyExists ? 409 : 400 });
        }
        return Response.json(result, { status: 200 });
      } catch {
        return Response.json(
          { created: false, error: 'Invalid room initialization payload.' },
          { status: 400 },
        );
      }
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }

    const state = this.loadState();
    if (!state) {
      return new Response('Room not found or expired', { status: 404 });
    }

    const currentSockets = this.ctx.getWebSockets();
    if (currentSockets.length >= MAX_SOCKETS_PER_ROOM) {
      return new Response('Room connection limit reached', { status: 429 });
    }

    const authenticated = request.headers.get('X-Eq-Authenticated') === '1';
    const playerId = authenticated ? request.headers.get('X-Eq-Player-Id') : null;
    const displayName = sanitizeDisplayName(request.headers.get('X-Eq-Display-Name'));
    const tag = authenticated ? request.headers.get('X-Eq-Tag') : null;
    const pvpElo = Number(request.headers.get('X-Eq-Pvp-Elo') || 1000);
    const pvpRd = Number(request.headers.get('X-Eq-Pvp-Rd') || 240);
    const pvpGames = Number(request.headers.get('X-Eq-Pvp-Games') || 0);
    const reclaiming = request.headers.get('X-Eq-Reclaiming') === '1';

    const caller: VerifiedCallerIdentity = {
      authenticated,
      playerId,
      displayName,
      tag,
      pvpElo,
      pvpRd,
      pvpGames,
    };

    let assignedRole: 'w' | 'b' | 'spectator' = 'spectator';
    let assignedToken: string | null = null;
    let pendingReclaim = false;

    // 1. Authenticated players auto-reconnect immediately by verified playerId
    if (
      authenticated &&
      playerId &&
      state.seats.w?.authenticated &&
      state.seats.w.playerId === playerId
    ) {
      assignedRole = 'w';
      assignedToken = state.seats.w.seatToken;
      state.seats.w.displayName = displayName;
      state.seats.w.connected = true;
      state.seats.w.disconnectedAt = null;
      this.maybeActivateMatch(state, Date.now());
    } else if (
      authenticated &&
      playerId &&
      state.seats.b?.authenticated &&
      state.seats.b.playerId === playerId
    ) {
      assignedRole = 'b';
      assignedToken = state.seats.b.seatToken;
      state.seats.b.displayName = displayName;
      state.seats.b.connected = true;
      state.seats.b.disconnectedAt = null;
      this.maybeActivateMatch(state, Date.now());
    } else if (reclaiming) {
      // Defer seat assignment until the client sends `{ type: 'auth', seatToken }` over the open socket
      // so a refreshing guest in a waiting room does not accidentally claim the opponent's seat.
      assignedRole = 'spectator';
      assignedToken = null;
      pendingReclaim = true;
    } else if (state.status === 'waiting') {
      const claimed = this.claimOpenSeat(state, caller);
      assignedRole = claimed.role;
      assignedToken = claimed.seatToken;
    }

    // Reserve 2 slots for players by capping non-reclaiming spectators at MAX_SPECTATORS_PER_ROOM
    if (
      assignedRole === 'spectator' &&
      !pendingReclaim &&
      this.countSpectators() >= MAX_SPECTATORS_PER_ROOM
    ) {
      return new Response('Spectator limit reached', { status: 429 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    const attachment: WsAttachment = {
      ...caller,
      role: assignedRole,
      seatToken: assignedToken,
      connectionId: crypto.randomUUID(),
      pendingReclaim,
    };
    server.serializeAttachment(attachment);

    this.saveState(state);
    await this.scheduleNextAlarm(state);
    this.broadcastState(state);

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

    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att) return;

    const nowMs = Date.now();
    if (!this.checkSocketRateLimit(att.connectionId, nowMs)) {
      ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded. Slow down.' }));
      return;
    }

    let payload: ClientWsMessage;
    try {
      payload = JSON.parse(message) as ClientWsMessage;
    } catch {
      return;
    }

    if (payload.type === 'ping') {
      if (
        typeof payload.rttMs === 'number' &&
        Number.isFinite(payload.rttMs) &&
        payload.rttMs >= 0
      ) {
        const clampedSample = Math.min(2000, Math.max(0, payload.rttMs));
        const prevRtt =
          att.rttMs ??
          (att.role === 'w' || att.role === 'b'
            ? this.lagCompMs.get(att.role)
            : undefined);
        const smoothedRtt =
          prevRtt === undefined
            ? Math.round(clampedSample)
            : Math.round(prevRtt * 0.7 + clampedSample * 0.3);

        ws.serializeAttachment({ ...att, rttMs: smoothedRtt });
        if (att.role === 'w' || att.role === 'b') {
          this.lagCompMs.set(att.role, smoothedRtt);
        }
      }

      const pong: { type: 'pong'; serverTime: number; t0?: number } = {
        type: 'pong',
        serverTime: nowMs,
      };
      if (typeof payload.t0 === 'number' && Number.isFinite(payload.t0)) {
        pong.t0 = payload.t0;
      }
      ws.send(JSON.stringify(pong));
      return;
    }

    const state = this.loadState();
    if (!state) return;

    // Post-connect seat-token reclaim handshake (keeps seatToken out of URLs and logs)
    if (payload.type === 'auth') {
      if (att.role === 'w' || att.role === 'b') {
        // Already assigned to a seat (e.g., authenticated player auto-reconnected on upgrade)
        return;
      }

      const candidateToken =
        typeof payload.seatToken === 'string' ? payload.seatToken.trim() : '';

      let matchedRole: 'w' | 'b' | null = null;
      let matchedToken: string | null = null;

      if (candidateToken.length > 0 && candidateToken.length <= 128) {
        // Only allow seatToken reclaim for guest seats, OR when verified playerId matches seat.playerId
        const canReclaimWhite =
          state.seats.w !== null &&
          (!state.seats.w.authenticated ||
            (att.authenticated &&
              att.playerId !== null &&
              att.playerId === state.seats.w.playerId));
        const canReclaimBlack =
          state.seats.b !== null &&
          (!state.seats.b.authenticated ||
            (att.authenticated &&
              att.playerId !== null &&
              att.playerId === state.seats.b.playerId));

        if (
          canReclaimWhite &&
          state.seats.w &&
          (await timingSafeEqualStrings(candidateToken, state.seats.w.seatToken))
        ) {
          matchedRole = 'w';
          matchedToken = state.seats.w.seatToken;
          state.seats.w.displayName = att.displayName;
          state.seats.w.connected = true;
          state.seats.w.disconnectedAt = null;
        } else if (
          canReclaimBlack &&
          state.seats.b &&
          (await timingSafeEqualStrings(candidateToken, state.seats.b.seatToken))
        ) {
          matchedRole = 'b';
          matchedToken = state.seats.b.seatToken;
          state.seats.b.displayName = att.displayName;
          state.seats.b.connected = true;
          state.seats.b.disconnectedAt = null;
        }
      }

      if (matchedRole) {
        ws.serializeAttachment({
          ...att,
          role: matchedRole,
          seatToken: matchedToken,
          pendingReclaim: false,
        });
        if (att.rttMs !== undefined) {
          this.lagCompMs.set(matchedRole, att.rttMs);
        }
        this.maybeActivateMatch(state, nowMs);
        this.saveState(state);
        await this.scheduleNextAlarm(state);
        this.broadcastState(state);
        return;
      }

      if (att.pendingReclaim) {
        // Stale or mismatched stored token: if room is still waiting with an open seat, claim it now
        const claimed = this.claimOpenSeat(state, att);
        if (claimed.role !== 'spectator') {
          ws.serializeAttachment({
            ...att,
            role: claimed.role,
            seatToken: claimed.seatToken,
            pendingReclaim: false,
          });
          this.saveState(state);
          await this.scheduleNextAlarm(state);
          this.broadcastState(state);
          return;
        }

        ws.serializeAttachment({ ...att, pendingReclaim: false });
        if (this.countSpectators() > MAX_SPECTATORS_PER_ROOM) {
          ws.close(1008, 'Spectator limit reached');
          return;
        }
        ws.send(JSON.stringify(this.buildSnapshotPayload(state, 'spectator', null, nowMs)));
      }
      return;
    }

    if (att.role === 'spectator') {
      ws.send(JSON.stringify({ type: 'error', message: 'Spectators cannot make moves.' }));
      return;
    }
    const role: PieceColor = att.role;

    if (payload.type === 'move') {
      if (state.status !== 'active') {
        ws.send(JSON.stringify({ type: 'error', message: 'Match is not active.' }));
        return;
      }
      if (state.turn !== role) {
        ws.send(JSON.stringify({ type: 'error', message: 'Not your turn.' }));
        return;
      }

      // Compute bounded lag-compensated clock deduction for timed moves after ply 0
      const lagBank = state.lagBankMs ?? { w: MAX_LAG_BANK_MS, b: MAX_LAG_BANK_MS };
      let nextWhiteMs = state.whiteMs;
      let nextBlackMs = state.blackMs;
      let appliedLagCredit = 0;

      if (state.baseSeconds > 0 && state.moves.length > 0 && state.turnStartedAt !== null) {
        const rawElapsed = Math.max(0, nowMs - state.turnStartedAt);
        const smoothedRtt = att.rttMs ?? this.lagCompMs.get(role) ?? 0;
        const estimatedOneWayLagMs = Math.max(0, Math.round(smoothedRtt / 2));
        const seatLagBankRemaining = Math.max(0, lagBank[role]);
        appliedLagCredit = Math.min(
          rawElapsed,
          estimatedOneWayLagMs,
          MAX_LAG_CREDIT_PER_MOVE_MS,
          seatLagBankRemaining,
        );
        const effectiveElapsed = Math.max(0, rawElapsed - appliedLagCredit);

        if (role === 'w') {
          nextWhiteMs = Math.max(0, state.whiteMs - effectiveElapsed);
          if (nextWhiteMs <= 0) {
            await this.finalizeGame(state, 'black', 'timeout', nowMs);
            return;
          }
        } else {
          nextBlackMs = Math.max(0, state.blackMs - effectiveElapsed);
          if (nextBlackMs <= 0) {
            await this.finalizeGame(state, 'white', 'timeout', nowMs);
            return;
          }
        }
      }

      if ((state.variant ?? 'standard') === 'fog_of_war') {
        const fromSq = String(payload.from || '').trim().toLowerCase();
        const toSq = String(payload.to || '').trim().toLowerCase();
        const promoPart =
          typeof payload.promotion === 'string' ? payload.promotion.trim().toLowerCase() : '';
        const candidateUci = `${fromSq}${toSq}${promoPart}`;
        const fogResult = applyFogOfWarMove(state.fen, candidateUci);

        if (!fogResult.valid || !fogResult.nextFen || !fogResult.san) {
          ws.send(JSON.stringify({ type: 'error', message: 'Illegal move.' }));
          return;
        }

        // Deduct consumed lag credit from the moving seat's lag bank and apply Fischer increment
        if (state.baseSeconds > 0 && state.moves.length > 0) {
          lagBank[role] = Math.max(0, lagBank[role] - appliedLagCredit);
          state.lagBankMs = lagBank;
          if (state.incrementSeconds > 0) {
            if (role === 'w') nextWhiteMs += state.incrementSeconds * 1000;
            else nextBlackMs += state.incrementSeconds * 1000;
          }
        }

        const nextPly = state.moves.length + 1;
        const entry: OnlineMoveEntry = {
          ply: nextPly,
          uci: candidateUci,
          san: fogResult.san,
          fenAfter: fogResult.nextFen,
          whiteMs: nextWhiteMs,
          blackMs: nextBlackMs,
          playedAt: nowMs,
        };

        state.moves.push(entry);
        state.fen = fogResult.nextFen;
        state.pgn = appendSanToPgn(state.pgn, nextPly, fogResult.san);
        state.turn = role === 'w' ? 'b' : 'w';
        state.whiteMs = nextWhiteMs;
        state.blackMs = nextBlackMs;
        state.turnStartedAt = nowMs;
        state.drawOfferBy = null;

        if (fogResult.capturedKing) {
          const winnerResult: 'white' | 'black' = fogResult.winner === 'w' ? 'white' : 'black';
          await this.finalizeGame(state, winnerResult, 'king_capture', nowMs);
          return;
        }

        this.saveState(state);
        await this.scheduleNextAlarm(state);
        this.broadcastMoveApplied(state, entry, nowMs);
        return;
      }

      const rules = new ChessRules();
      if (state.pgn) {
        rules.loadPgn(state.pgn);
      } else {
        rules.loadFen(state.fen);
      }

      const moved = rules.makeMove(
        String(payload.from || ''),
        String(payload.to || ''),
        payload.promotion,
      );
      if (!moved) {
        ws.send(JSON.stringify({ type: 'error', message: 'Illegal move.' }));
        return;
      }

      // Deduct consumed lag credit from the moving seat's lag bank and apply Fischer increment
      if (state.baseSeconds > 0 && state.moves.length > 0) {
        lagBank[role] = Math.max(0, lagBank[role] - appliedLagCredit);
        state.lagBankMs = lagBank;
        if (state.incrementSeconds > 0) {
          if (role === 'w') nextWhiteMs += state.incrementSeconds * 1000;
          else nextBlackMs += state.incrementSeconds * 1000;
        }
      }

      const nextFen = rules.fen();
      const nextPgn = rules.pgn();
      const entry: OnlineMoveEntry = {
        ply: state.moves.length + 1,
        uci: moved.uci,
        san: moved.san,
        fenAfter: nextFen,
        whiteMs: nextWhiteMs,
        blackMs: nextBlackMs,
        playedAt: nowMs,
      };

      state.moves.push(entry);
      state.fen = nextFen;
      state.pgn = nextPgn;
      state.turn = rules.turn();
      state.whiteMs = nextWhiteMs;
      state.blackMs = nextBlackMs;
      state.turnStartedAt = nowMs;
      state.drawOfferBy = null;

      const gameStatus = rules.getStatus();
      if (gameStatus.over) {
        const res: 'white' | 'black' | 'draw' =
          gameStatus.winner === 'w'
            ? 'white'
            : gameStatus.winner === 'b'
              ? 'black'
              : 'draw';
        await this.finalizeGame(state, res, gameStatus.type ?? 'draw', nowMs);
        return;
      }

      this.saveState(state);
      await this.scheduleNextAlarm(state);
      this.broadcastMoveApplied(state, entry, nowMs);
      return;
    }

    if (payload.type === 'resign' && state.status === 'active') {
      const winner = role === 'w' ? 'black' : 'white';
      await this.finalizeGame(state, winner, 'resign', nowMs);
      return;
    }

    if (payload.type === 'offer_draw' && state.status === 'active') {
      state.drawOfferBy = role;
      this.saveState(state);
      this.broadcastState(state);
      return;
    }

    if (
      payload.type === 'accept_draw' &&
      state.status === 'active' &&
      state.drawOfferBy &&
      state.drawOfferBy !== role
    ) {
      await this.finalizeGame(state, 'draw', 'agreement', nowMs);
      return;
    }

    if (payload.type === 'decline_draw' && state.status === 'active' && state.drawOfferBy) {
      state.drawOfferBy = null;
      this.saveState(state);
      this.broadcastState(state);
      return;
    }

    if (payload.type === 'claim_timeout' && state.status === 'active' && state.baseSeconds > 0) {
      if (state.moves.length > 0) {
        const clocks = this.computeLiveClocks(state, nowMs);
        if (clocks.whiteMs <= 0) {
          await this.finalizeGame(state, 'black', 'timeout', nowMs);
          return;
        }
        if (clocks.blackMs <= 0) {
          await this.finalizeGame(state, 'white', 'timeout', nowMs);
          return;
        }
      }

      // Allow claiming abandonment victory after opponent has been disconnected for >= 60s
      this.refreshConnectedFlags(state, nowMs);
      const opponentRole: PieceColor = role === 'w' ? 'b' : 'w';
      const oppSeat = state.seats[opponentRole];
      if (
        oppSeat &&
        !oppSeat.connected &&
        typeof oppSeat.disconnectedAt === 'number' &&
        nowMs - oppSeat.disconnectedAt >= DISCONNECT_ABANDON_MS
      ) {
        const winner = role === 'w' ? 'white' : 'black';
        await this.finalizeGame(state, winner, 'abandonment', nowMs);
      }
      return;
    }

    if (payload.type === 'request_rematch' && state.status === 'finished') {
      if (!state.rematchVotes.includes(role)) {
        state.rematchVotes.push(role);
      }
      if (
        state.rematchVotes.includes('w') &&
        state.rematchVotes.includes('b') &&
        state.seats.w &&
        state.seats.b
      ) {
        // Swap White & Black seats for fair rematch and update WebSocket attachments!
        const prevW = state.seats.w;
        const prevB = state.seats.b;
        state.seats.w = prevB;
        state.seats.b = prevW;

        const prevWRtt = this.lagCompMs.get('w');
        const prevBRtt = this.lagCompMs.get('b');
        this.lagCompMs.clear();
        if (prevBRtt !== undefined) this.lagCompMs.set('w', prevBRtt);
        if (prevWRtt !== undefined) this.lagCompMs.set('b', prevWRtt);

        for (const sock of this.ctx.getWebSockets()) {
          const sockAtt = sock.deserializeAttachment() as WsAttachment | null;
          if (!sockAtt) continue;
          if (sockAtt.role === 'w') {
            sock.serializeAttachment({ ...sockAtt, role: 'b' });
          } else if (sockAtt.role === 'b') {
            sock.serializeAttachment({ ...sockAtt, role: 'w' });
          }
        }

        const baseMs = state.baseSeconds * 1000;
        const rematchFen = state.initialFen ?? STARTING_FEN;
        const rematchRules = new ChessRules(rematchFen);
        state.status = 'active';
        state.startedAt = nowMs;
        state.finishedAt = null;
        state.fen = rematchRules.fen();
        state.pgn = '';
        state.turn = rematchRules.turn();
        state.whiteMs = baseMs;
        state.blackMs = baseMs;
        state.turnStartedAt = nowMs;
        state.lagBankMs = { w: MAX_LAG_BANK_MS, b: MAX_LAG_BANK_MS };
        state.moves = [];
        state.drawOfferBy = null;
        state.rematchVotes = [];
        state.winner = null;
        state.result = null;
        state.termination = null;
        state.ratingUpdate = null;
        state.ratedRecorded = false;
        state.ratedActive = Boolean(
          state.ratedRequested &&
            state.variant !== 'fog_of_war' &&
            state.seats.w.authenticated &&
            state.seats.b.authenticated &&
            state.seats.w.playerId &&
            state.seats.b.playerId &&
            state.seats.w.playerId !== state.seats.b.playerId,
        );
      }
      this.saveState(state);
      await this.scheduleNextAlarm(state);
      this.broadcastState(state);
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (att?.connectionId) {
      this.rateLimits.delete(att.connectionId);
    }
    const state = this.loadState();
    if (!state) return;
    const nowMs = Date.now();
    this.refreshConnectedFlags(state, nowMs, ws);
    this.saveState(state);
    await this.scheduleNextAlarm(state);
    this.broadcastState(state, ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (att?.connectionId) {
      this.rateLimits.delete(att.connectionId);
    }
    const state = this.loadState();
    if (!state) return;
    const nowMs = Date.now();
    this.refreshConnectedFlags(state, nowMs, ws);
    this.saveState(state);
    await this.scheduleNextAlarm(state);
    this.broadcastState(state, ws);
  }

  /** Alarm handler: enforces first-move auto-abort, clock timeouts, disconnect abandonment, and room cleanup. */
  override async alarm(): Promise<void> {
    const state = this.loadState();
    if (!state) return;

    const nowMs = Date.now();

    // 1. First-move auto-abort (30s) in timed games with < 2 plies played (unrated)
    if (state.status === 'active' && state.baseSeconds > 0 && state.moves.length < 2) {
      const anchor = state.turnStartedAt ?? state.startedAt ?? state.updatedAt;
      if (nowMs - anchor >= FIRST_MOVE_ABORT_MS) {
        await this.finalizeGame(state, 'aborted', 'aborted', nowMs);
        return;
      }
    }

    // 2. Authoritative clock timeout
    if (state.status === 'active' && state.baseSeconds > 0 && state.moves.length > 0) {
      const clocks = this.computeLiveClocks(state, nowMs);
      if (clocks.whiteMs <= 0) {
        await this.finalizeGame(state, 'black', 'timeout', nowMs);
        return;
      }
      if (clocks.blackMs <= 0) {
        await this.finalizeGame(state, 'white', 'timeout', nowMs);
        return;
      }
    }

    // 3. Disconnect abandonment (60s) when one player is offline and opponent remains connected
    if (state.status === 'active' && state.baseSeconds > 0 && state.moves.length >= 2) {
      this.refreshConnectedFlags(state, nowMs);
      const wSeat = state.seats.w;
      const bSeat = state.seats.b;
      if (
        wSeat &&
        !wSeat.connected &&
        typeof wSeat.disconnectedAt === 'number' &&
        nowMs - wSeat.disconnectedAt >= DISCONNECT_ABANDON_MS &&
        bSeat?.connected
      ) {
        await this.finalizeGame(state, 'black', 'abandonment', nowMs);
        return;
      }
      if (
        bSeat &&
        !bSeat.connected &&
        typeof bSeat.disconnectedAt === 'number' &&
        nowMs - bSeat.disconnectedAt >= DISCONNECT_ABANDON_MS &&
        wSeat?.connected
      ) {
        await this.finalizeGame(state, 'white', 'abandonment', nowMs);
        return;
      }
    }

    const inactiveMs = nowMs - state.updatedAt;
    const shouldExpire =
      (state.status === 'waiting' && inactiveMs >= WAITING_EXPIRY_MS) ||
      (state.status === 'finished' && inactiveMs >= FINISHED_EXPIRY_MS) ||
      (state.status === 'active' && inactiveMs >= ACTIVE_ABANDONED_EXPIRY_MS);

    if (shouldExpire && this.ctx.getWebSockets().length === 0) {
      this.ctx.storage.sql.exec('DELETE FROM room_state');
      return;
    }

    await this.scheduleNextAlarm(state);
  }
}
