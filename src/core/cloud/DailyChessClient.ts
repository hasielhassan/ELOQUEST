/**
 * Typed frontend HTTP client for ELOQUEST Daily (Correspondence) Chess on Cloudflare D1.
 *
 * - Always degrades gracefully offline or when unauthenticated without throwing uncaught errors.
 * - Zero email notifications; turn counts are retrieved directly from `listDailyGames().myTurnCount`.
 */

import type { PieceColor, PromotionPiece } from '../storage/types';

export type DailyDaysPerMove = 1 | 3 | 7;
export type DailyVariant = 'standard' | 'chess960';
export type DailyGameStatus = 'waiting' | 'active' | 'finished';

export interface DailyGameDto {
  id: string;
  whitePlayerId: string | null;
  blackPlayerId: string | null;
  whiteName: string;
  blackName: string;
  variant: DailyVariant;
  initialFen: string;
  fen: string;
  pgn: string;
  turn: PieceColor;
  status: DailyGameStatus;
  result: 'white' | 'black' | 'draw' | 'aborted' | null;
  endReason: string | null;
  daysPerMove: DailyDaysPerMove;
  deadlineAt: number | null;
  moveCount: number;
  createdAt: number;
  updatedAt: number;
  yourColor: PieceColor | null;
  isYourTurn: boolean;
}

export interface DailyMoveDto {
  ply: number;
  uci: string;
  san: string;
  fenAfter: string;
  playedBy: string;
  playedAt: number;
}

export interface DailyConditionalDto {
  fenKey: string;
  replyUci: string;
  createdAt: number;
}

export interface DailyConditionalInput {
  fenKey: string;
  replyUci: string;
}

export interface DailyGameListResponse {
  games: DailyGameDto[];
  activeGames: DailyGameDto[];
  waitingGames: DailyGameDto[];
  finishedGames: DailyGameDto[];
  myTurnCount: number;
}

export interface DailyGameDetailResponse {
  game: DailyGameDto;
  moves: DailyMoveDto[];
  conditionals: DailyConditionalDto[];
  yourColor: PieceColor | null;
}

export interface CreateDailyGameParams {
  daysPerMove?: DailyDaysPerMove;
  variant?: DailyVariant;
  preferredColor?: 'w' | 'b' | 'random';
  initialFen?: string;
}

export interface CreateDailyGameResult {
  ok: boolean;
  game?: DailyGameDto;
  invitePath?: string;
  error?: string;
}

export interface JoinDailyGameResult {
  ok: boolean;
  game?: DailyGameDto;
  yourColor?: PieceColor | null;
  error?: string;
}

export interface PlayDailyMoveParams {
  uci?: string;
  from?: string;
  to?: string;
  promotion?: PromotionPiece;
}

export interface PlayDailyMoveResult {
  ok: boolean;
  game?: DailyGameDto;
  appliedMove?: DailyMoveDto;
  conditionalReplies?: DailyMoveDto[];
  movesCount?: number;
  error?: string;
}

export interface SaveDailyConditionalsResult {
  ok: boolean;
  count?: number;
  conditionals?: DailyConditionalDto[];
  error?: string;
}

export interface ResignDailyGameResult {
  ok: boolean;
  game?: DailyGameDto;
  error?: string;
}

async function fetchDailyJson<T>(
  input: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(input, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export async function listDailyGames(): Promise<DailyGameListResponse | null> {
  const res = await fetchDailyJson<DailyGameListResponse>('/api/daily');
  return res.ok && res.data ? res.data : null;
}

export async function createDailyGame(
  params: CreateDailyGameParams = {},
): Promise<CreateDailyGameResult> {
  const res = await fetchDailyJson<{
    game?: DailyGameDto;
    invitePath?: string;
    error?: string;
  }>('/api/daily', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return {
    ok: res.ok && Boolean(res.data?.game),
    game: res.data?.game,
    invitePath: res.data?.invitePath,
    error: res.data?.error ?? (res.ok ? undefined : 'Failed to create daily game.'),
  };
}

export async function getDailyGame(
  gameId: string,
): Promise<DailyGameDetailResponse | null> {
  const cleanId = gameId.trim();
  if (!cleanId) return null;
  const res = await fetchDailyJson<DailyGameDetailResponse>(
    `/api/daily/${encodeURIComponent(cleanId)}`,
  );
  return res.ok && res.data ? res.data : null;
}

export async function joinDailyGame(gameId: string): Promise<JoinDailyGameResult> {
  const cleanId = gameId.trim();
  if (!cleanId) {
    return { ok: false, error: 'Missing daily game ID.' };
  }
  const res = await fetchDailyJson<{
    game?: DailyGameDto;
    yourColor?: PieceColor | null;
    error?: string;
  }>(`/api/daily/${encodeURIComponent(cleanId)}/join`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return {
    ok: res.ok && Boolean(res.data?.game),
    game: res.data?.game,
    yourColor: res.data?.yourColor,
    error: res.data?.error ?? (res.ok ? undefined : 'Failed to join daily game.'),
  };
}

export async function playDailyMove(
  gameId: string,
  move: PlayDailyMoveParams,
): Promise<PlayDailyMoveResult> {
  const cleanId = gameId.trim();
  if (!cleanId) {
    return { ok: false, error: 'Missing daily game ID.' };
  }
  const res = await fetchDailyJson<{
    game?: DailyGameDto;
    appliedMove?: DailyMoveDto;
    conditionalReplies?: DailyMoveDto[];
    movesCount?: number;
    error?: string;
  }>(`/api/daily/${encodeURIComponent(cleanId)}/move`, {
    method: 'POST',
    body: JSON.stringify(move),
  });
  return {
    ok: res.ok && Boolean(res.data?.game),
    game: res.data?.game,
    appliedMove: res.data?.appliedMove,
    conditionalReplies: res.data?.conditionalReplies ?? [],
    movesCount: res.data?.movesCount,
    error: res.data?.error ?? (res.ok ? undefined : 'Failed to submit daily move.'),
  };
}

export async function saveDailyConditionals(
  gameId: string,
  conditionals: DailyConditionalInput[],
): Promise<SaveDailyConditionalsResult> {
  const cleanId = gameId.trim();
  if (!cleanId) {
    return { ok: false, error: 'Missing daily game ID.' };
  }
  const res = await fetchDailyJson<{
    ok?: boolean;
    count?: number;
    conditionals?: DailyConditionalDto[];
    error?: string;
  }>(`/api/daily/${encodeURIComponent(cleanId)}/conditionals`, {
    method: 'PUT',
    body: JSON.stringify({ conditionals }),
  });
  return {
    ok: res.ok && Boolean(res.data?.ok),
    count: res.data?.count,
    conditionals: res.data?.conditionals,
    error: res.data?.error ?? (res.ok ? undefined : 'Failed to save conditional moves.'),
  };
}

export async function resignDailyGame(gameId: string): Promise<ResignDailyGameResult> {
  const cleanId = gameId.trim();
  if (!cleanId) {
    return { ok: false, error: 'Missing daily game ID.' };
  }
  const res = await fetchDailyJson<{
    game?: DailyGameDto;
    error?: string;
  }>(`/api/daily/${encodeURIComponent(cleanId)}/resign`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return {
    ok: res.ok && Boolean(res.data?.game),
    game: res.data?.game,
    error: res.data?.error ?? (res.ok ? undefined : 'Failed to resign daily game.'),
  };
}

export const dailyChessClient = {
  listDailyGames,
  createDailyGame,
  getDailyGame,
  joinDailyGame,
  playDailyMove,
  saveDailyConditionals,
  resignDailyGame,
};
