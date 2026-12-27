/**
 * Framework-agnostic WebSocket client for Cloudflare Durable Object MatchRooms.
 * Handles seatToken persistence across reconnects, offline/visibility-aware reconnect backoff,
 * and typed state snapshots.
 */

import type { PieceColor, PromotionPiece } from '../storage/types';

export interface OnlineSeat {
  authenticated: boolean;
  displayName: string;
  tag: string | null;
  pvpElo: number;
  connected: boolean;
  disconnectedAt?: number | null;
}

export interface OnlineMoveItem {
  ply: number;
  uci: string;
  san: string;
  fenAfter: string;
  whiteMs: number;
  blackMs: number;
  playedAt: number;
}

export interface OnlineRatingUpdate {
  whiteDelta: number;
  blackDelta: number;
  whiteNewElo: number;
  blackNewElo: number;
}

export type MatchVariant = 'standard' | 'chess960' | 'fog_of_war';

export interface OnlineRoomSnapshot {
  roomCode: string;
  status: 'waiting' | 'active' | 'finished';
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  variant?: MatchVariant;
  initialFen?: string;
  ratedRequested: boolean;
  ratedActive: boolean;
  fen: string;
  pgn: string;
  turn: PieceColor;
  whiteMs: number;
  blackMs: number;
  turnStartedAt?: number | null;
  clockRunning: boolean;
  white: OnlineSeat | null;
  black: OnlineSeat | null;
  moves: OnlineMoveItem[];
  movesCount?: number;
  drawOfferBy: PieceColor | null;
  rematchVotes: PieceColor[];
  winner: PieceColor | null;
  result: 'white' | 'black' | 'draw' | 'aborted' | null;
  termination: string | null;
  ratingUpdate: OnlineRatingUpdate | null;
}

export interface OnlineRoomEventPayload {
  serverTime: number;
  yourRole: 'w' | 'b' | 'spectator';
  seatToken: string | null;
  room: OnlineRoomSnapshot;
}

export interface OnlineTelemetry {
  rttMs: number;
  clockOffsetMs: number;
}

export interface OnlineMoveAppliedFrame {
  type: 'move_applied';
  move: OnlineMoveItem;
  fen: string;
  turn: PieceColor;
  status: 'waiting' | 'active' | 'finished';
  result: 'white' | 'black' | 'draw' | 'aborted' | null;
  endReason: string | null;
  moveCount: number;
  whiteMs: number;
  blackMs: number;
  turnStartedAt: number | null;
  serverTime: number;
}

export type OnlineConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'closed';

export interface OnlineClientCallbacks {
  onState: (payload: OnlineRoomEventPayload) => void;
  onStatus: (status: OnlineConnectionStatus) => void;
  onError: (message: string) => void;
  onTelemetry?: (telemetry: OnlineTelemetry) => void;
}

const SEAT_STORAGE_PREFIX = 'eloquest_seat_';
const ACTIVE_PING_INTERVAL_MS = 6_000;
const IDLE_PING_INTERVAL_MS = 25_000;

function readStoredSeatToken(roomCode: string): string {
  try {
    return sessionStorage.getItem(`${SEAT_STORAGE_PREFIX}${roomCode}`) ?? '';
  } catch {
    return '';
  }
}

function saveStoredSeatToken(roomCode: string, token: string | null): void {
  if (!token) return;
  try {
    sessionStorage.setItem(`${SEAT_STORAGE_PREFIX}${roomCode}`, token);
  } catch {
    // Ignore restricted storage mode
  }
}

function isEnvironmentReadyToConnect(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return false;
  }
  return true;
}

export class OnlineMatchClient {
  private ws: WebSocket | null = null;
  private roomCode = '';
  private displayName = 'Player';
  private callbacks: OnlineClientCallbacks;
  private closedByUser = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingIntervalMs = IDLE_PING_INTERVAL_MS;
  private pendingReconnect = false;
  private lifecycleBound = false;

  private lastState: OnlineRoomEventPayload | null = null;
  private rttMs: number | null = null;
  private clockOffsetMs = 0;

  private readonly handleOnline = () => {
    this.resumeReconnectIfNeeded();
  };

  private readonly handleOffline = () => {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.pendingReconnect = true;
    }
  };

  private readonly handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.pendingReconnect = true;
      }
      return;
    }
    this.resumeReconnectIfNeeded();
  };

  constructor(callbacks: OnlineClientCallbacks) {
    this.callbacks = callbacks;
  }

  getTelemetry(): OnlineTelemetry | null {
    if (this.rttMs === null) return null;
    return {
      rttMs: Math.round(this.rttMs),
      clockOffsetMs: Math.round(this.clockOffsetMs),
    };
  }

  private bindLifecycleListeners(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private unbindLifecycleListeners(): void {
    if (!this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = false;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private sendPing(): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const frame: { type: 'ping'; t0: number; rttMs?: number } = {
      type: 'ping',
      t0: Date.now(),
    };
    if (this.rttMs !== null) {
      frame.rttMs = Math.round(this.rttMs);
    }
    this.ws.send(JSON.stringify(frame));
  }

  private syncPingInterval(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const desiredInterval =
      this.lastState?.room.status === 'active'
        ? ACTIVE_PING_INTERVAL_MS
        : IDLE_PING_INTERVAL_MS;
    if (this.pingTimer && this.pingIntervalMs === desiredInterval) return;

    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.pingIntervalMs = desiredInterval;
    this.pingTimer = setInterval(() => {
      this.sendPing();
    }, desiredInterval);
  }

  private resumeReconnectIfNeeded(): void {
    if (this.closedByUser || !this.roomCode) return;
    if (!isEnvironmentReadyToConnect()) return;

    const socketOpenOrConnecting =
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING);
    if (socketOpenOrConnecting) return;

    if (this.pendingReconnect || this.reconnectTimer) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.pendingReconnect = false;
      this.openSocket(true);
    }
  }

  connect(roomCode: string, displayName: string): void {
    this.disconnect();
    this.closedByUser = false;
    this.reconnectAttempts = 0;
    this.pendingReconnect = false;
    this.roomCode = roomCode.trim().toUpperCase();
    this.displayName = displayName.trim() || 'Player';
    this.bindLifecycleListeners();
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.closedByUser || !this.roomCode) return;

    // Pause reconnect attempts while offline or backgrounded so we do not burn retry budget
    if (!isEnvironmentReadyToConnect()) {
      this.pendingReconnect = true;
      this.callbacks.onStatus('reconnecting');
      return;
    }

    this.pendingReconnect = false;
    this.callbacks.onStatus(isReconnect ? 'reconnecting' : 'connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const seatToken = readStoredSeatToken(this.roomCode);
    const params = new URLSearchParams({
      name: this.displayName,
    });
    if (seatToken) params.set('reclaiming', '1');

    const wsUrl = `${protocol}//${window.location.host}/api/rooms/${encodeURIComponent(this.roomCode)}/ws?${params.toString()}`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.pendingReconnect = false;
        this.callbacks.onStatus('connected');
        const storedToken = readStoredSeatToken(this.roomCode);
        if (storedToken && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', seatToken: storedToken }));
        }
        this.sendPing();
        this.syncPingInterval();
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as
            | ({ type: 'state' } & OnlineRoomEventPayload)
            | OnlineMoveAppliedFrame
            | { type: 'error'; message: string }
            | { type: 'pong'; serverTime: number; t0?: number };

          if (parsed.type === 'state') {
            saveStoredSeatToken(this.roomCode, parsed.seatToken);
            const nextPayload: OnlineRoomEventPayload = {
              serverTime: parsed.serverTime,
              yourRole: parsed.yourRole,
              seatToken: parsed.seatToken,
              room: parsed.room,
            };
            this.lastState = nextPayload;
            this.syncPingInterval();
            this.callbacks.onState(nextPayload);
          } else if (parsed.type === 'move_applied') {
            if (!this.lastState) return;
            const prevRoom = this.lastState.room;
            const alreadyApplied =
              prevRoom.moves.length > 0 &&
              prevRoom.moves[prevRoom.moves.length - 1].ply === parsed.move.ply;
            const nextMoves = alreadyApplied
              ? prevRoom.moves
              : [...prevRoom.moves, parsed.move];
            const nextRoom: OnlineRoomSnapshot = {
              ...prevRoom,
              fen: parsed.fen,
              turn: parsed.turn,
              status: parsed.status,
              result: parsed.result,
              termination: parsed.endReason ?? prevRoom.termination,
              whiteMs: parsed.whiteMs,
              blackMs: parsed.blackMs,
              turnStartedAt: parsed.turnStartedAt,
              clockRunning:
                parsed.status === 'active' &&
                prevRoom.baseSeconds > 0 &&
                nextMoves.length > 0,
              moves: nextMoves,
              drawOfferBy: null,
            };
            const nextPayload: OnlineRoomEventPayload = {
              serverTime: parsed.serverTime,
              yourRole: this.lastState.yourRole,
              seatToken: this.lastState.seatToken,
              room: nextRoom,
            };
            this.lastState = nextPayload;
            this.syncPingInterval();
            this.callbacks.onState(nextPayload);
          } else if (parsed.type === 'pong') {
            if (
              typeof parsed.t0 === 'number' &&
              Number.isFinite(parsed.t0) &&
              typeof parsed.serverTime === 'number' &&
              Number.isFinite(parsed.serverTime)
            ) {
              const now = Date.now();
              const sampleRtt = Math.max(0, Math.min(10_000, now - parsed.t0));
              const sampleOffset = parsed.serverTime - (parsed.t0 + sampleRtt / 2);
              if (this.rttMs === null) {
                this.rttMs = sampleRtt;
                this.clockOffsetMs = sampleOffset;
              } else {
                this.rttMs = this.rttMs * 0.75 + sampleRtt * 0.25;
                this.clockOffsetMs = this.clockOffsetMs * 0.75 + sampleOffset * 0.25;
              }
              const telemetry = this.getTelemetry();
              if (telemetry) {
                this.callbacks.onTelemetry?.(telemetry);
              }
            }
          } else if (parsed.type === 'error') {
            this.callbacks.onError(parsed.message);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        // Error is followed by onclose which manages reconnection
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) {
          this.ws = null;
        }
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.closedByUser) {
          this.callbacks.onStatus('closed');
          return;
        }
        if (ev.code === 1008) {
          this.unbindLifecycleListeners();
          this.callbacks.onStatus('closed');
          this.callbacks.onError('Connection closed. Room may have expired.');
          return;
        }

        // Wait until back online and visible without burning the 6-attempt budget
        if (!isEnvironmentReadyToConnect()) {
          this.pendingReconnect = true;
          this.callbacks.onStatus('reconnecting');
          return;
        }

        if (this.reconnectAttempts >= 6) {
          this.unbindLifecycleListeners();
          this.callbacks.onStatus('closed');
          this.callbacks.onError('Connection closed. Room may have expired.');
          return;
        }

        this.reconnectAttempts += 1;
        const delayMs = Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempts));
        this.callbacks.onStatus('reconnecting');
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.openSocket(true);
        }, delayMs);
      };
    } catch {
      this.unbindLifecycleListeners();
      this.callbacks.onStatus('closed');
      this.callbacks.onError('Could not connect to multiplayer room.');
    }
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendMove(from: string, to: string, promotion?: PromotionPiece): void {
    this.send({ type: 'move', from, to, promotion });
  }

  resign(): void {
    this.send({ type: 'resign' });
  }

  offerDraw(): void {
    this.send({ type: 'offer_draw' });
  }

  acceptDraw(): void {
    this.send({ type: 'accept_draw' });
  }

  declineDraw(): void {
    this.send({ type: 'decline_draw' });
  }

  claimTimeout(): void {
    this.send({ type: 'claim_timeout' });
  }

  requestRematch(): void {
    this.send({ type: 'request_rematch' });
  }

  disconnect(): void {
    this.closedByUser = true;
    this.pendingReconnect = false;
    this.lastState = null;
    this.rttMs = null;
    this.clockOffsetMs = 0;
    this.unbindLifecycleListeners();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.callbacks.onStatus('idle');
  }
}
