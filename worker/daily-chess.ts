/**
 * Stateless D1 HTTP API handlers for Daily (Correspondence) Chess + Conditional Move Trees.
 *
 * - Runs 100% on Cloudflare D1 SQLite with zero Durable Object overhead.
 * - Strictly Zero-PII: never stores email addresses, never sends email notifications.
 * - Evaluates pre-programmed conditional move trees synchronously inside atomic D1 batches.
 */

import { ChessRules, STARTING_FEN, type GameStatus } from '../src/core/chess/ChessRules';
import type { PieceColor, PromotionPiece } from '../src/core/storage/types';
import { generateRoomCode } from './crypto';

const CHESS960_KNIGHT_SLOTS: ReadonlyArray<readonly [number, number]> = [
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

function generateRandomChess960Fen(): string {
  const limit = Math.floor(65536 / 960) * 960;
  const buf = new Uint16Array(1);
  let id = 518;
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      id = buf[0] % 960;
      break;
    }
  }

  const rank: Array<string | null> = new Array<string | null>(8).fill(null);
  const bLight = id % 4;
  const n2 = Math.floor(id / 4);
  rank[bLight * 2 + 1] = 'B';

  const bDark = n2 % 4;
  const n3 = Math.floor(n2 / 4);
  rank[bDark * 2] = 'B';

  const queenSlot = n3 % 6;
  const n4 = Math.floor(n3 / 6);
  const emptyAfterBishops = rank.reduce<number[]>((acc, v, idx) => {
    if (v === null) acc.push(idx);
    return acc;
  }, []);
  rank[emptyAfterBishops[queenSlot]] = 'Q';

  const [nSlotA, nSlotB] = CHESS960_KNIGHT_SLOTS[n4];
  const emptyAfterQueen = rank.reduce<number[]>((acc, v, idx) => {
    if (v === null) acc.push(idx);
    return acc;
  }, []);
  rank[emptyAfterQueen[nSlotA]] = 'N';
  rank[emptyAfterQueen[nSlotB]] = 'N';

  const finalEmpty = rank.reduce<number[]>((acc, v, idx) => {
    if (v === null) acc.push(idx);
    return acc;
  }, []);
  rank[finalEmpty[0]] = 'R';
  rank[finalEmpty[1]] = 'K';
  rank[finalEmpty[2]] = 'R';

  const whiteBackRank = rank.join('');
  return `${whiteBackRank.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${whiteBackRank} w KQkq - 0 1`;
}

export const MAX_CONDITIONALS_PER_PLAYER = 20;
export const MAX_CONDITIONAL_CHAIN = 8;
export const MS_PER_DAY = 86_400_000;
export const ALLOWED_DAYS_PER_MOVE = [1, 3, 7] as const;
export const MAX_ACTIVE_DAILY_GAMES_PER_PLAYER = 25;

const MAX_DAILY_JSON_BYTES = 16_384;
const DAILY_ID_REGEX = /^[A-Za-z0-9_-]{4,64}$/;
const textDecoder = new TextDecoder();

export type DailyDaysPerMove = (typeof ALLOWED_DAYS_PER_MOVE)[number];
export type DailyVariant = 'standard' | 'chess960';
export type DailyStatus = 'waiting' | 'active' | 'finished';

export interface DailyAuthPlayer {
  id: string;
  display_name: string;
  tag: string;
}

export interface DailyD1Result<T = unknown> {
  meta: { changes?: number };
  results: T[];
}

export interface DailyD1PreparedStatement {
  bind(...values: unknown[]): this;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<DailyD1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<DailyD1Result<T>>;
}

export interface DailyD1Database<TStmt extends DailyD1PreparedStatement = DailyD1PreparedStatement> {
  prepare(query: string): TStmt;
  batch<T = unknown>(statements: TStmt[]): Promise<DailyD1Result<T>[]>;
}

export interface DailyChessEnv<TStmt extends DailyD1PreparedStatement = DailyD1PreparedStatement> {
  DB: DailyD1Database<TStmt>;
}

export interface DailyGameRow {
  id: string;
  white_player_id: string | null;
  black_player_id: string | null;
  white_name: string;
  black_name: string;
  variant: string;
  initial_fen: string;
  fen: string;
  pgn: string;
  turn: string;
  status: string;
  result: string | null;
  end_reason: string | null;
  days_per_move: number;
  deadline_at: number | null;
  move_count: number;
  created_at: number;
  updated_at: number;
}

export interface DailyMoveRow {
  game_id: string;
  ply: number;
  uci: string;
  san: string;
  fen_after: string;
  played_by: string;
  played_at: number;
}

export interface DailyConditionalRow {
  game_id: string;
  player_id: string;
  fen_key: string;
  reply_uci: string;
  created_at: number;
}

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
  status: DailyStatus;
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

export interface ConditionalChainMove {
  uci: string;
  san: string;
  fenAfter: string;
  playedByColor: PieceColor;
  matchedFenKey: string;
}

export interface ConditionalChainResult {
  finalFen: string;
  finalPgn: string;
  finalTurn: PieceColor;
  appliedMoves: ConditionalChainMove[];
  gameStatus: GameStatus;
}

/**
 * Normalizes a full 6-field FEN or 4-field position key to its canonical 4-field position key:
 * `<piece-placement> <active-color> <castling-availability> <en-passant-square>`.
 */
export function normalizeFenKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return fen.trim();
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

/**
 * Pure, unit-testable helper that synchronously evaluates pre-programmed conditional
 * replies (`fen_key -> reply_uci`) starting from `startFen`.
 *
 * - Matches either exact full FEN keys or normalized 4-field FEN position keys.
 * - Safely ignores illegal or malformed conditional replies without throwing.
 * - Enforces `maxSteps` (bounded by `MAX_CONDITIONAL_CHAIN`) to guarantee termination.
 */
export function evaluateConditionalChain(
  startFen: string,
  opponentConditionalsMap: ReadonlyMap<string, string> | Record<string, string>,
  maxSteps: number = MAX_CONDITIONAL_CHAIN,
  initialPgn?: string,
): ConditionalChainResult {
  const rules = new ChessRules();
  const loaded =
    initialPgn && initialPgn.trim().length > 0
      ? rules.loadPgn(initialPgn) || rules.loadFen(startFen)
      : rules.loadFen(startFen);

  if (!loaded) {
    return {
      finalFen: startFen,
      finalPgn: initialPgn ?? '',
      finalTurn: 'w',
      appliedMoves: [],
      gameStatus: { over: false, winner: null },
    };
  }

  // Build normalized lookup so both exact 6-field FENs and 4-field position keys resolve cleanly
  const exactLookup = new Map<string, { uci: string; rawKey: string }>();
  const normalizedLookup = new Map<string, { uci: string; rawKey: string }>();

  const entries: Array<[string, string]> =
    opponentConditionalsMap instanceof Map
      ? Array.from(opponentConditionalsMap.entries())
      : Object.entries(opponentConditionalsMap);

  for (const [key, value] of entries) {
    if (typeof key !== 'string' || typeof value !== 'string') continue;
    const trimmedKey = key.trim();
    const trimmedUci = value.trim().toLowerCase();
    if (!trimmedKey || !trimmedUci) continue;
    exactLookup.set(trimmedKey, { uci: trimmedUci, rawKey: trimmedKey });
    const norm = normalizeFenKey(trimmedKey);
    if (!normalizedLookup.has(norm)) {
      normalizedLookup.set(norm, { uci: trimmedUci, rawKey: trimmedKey });
    }
  }

  const limit = Math.max(0, Math.min(MAX_CONDITIONAL_CHAIN, Math.floor(maxSteps)));
  const appliedMoves: ConditionalChainMove[] = [];

  for (let step = 0; step < limit; step++) {
    if (rules.getStatus().over) break;

    const currentFen = rules.fen();
    const match =
      exactLookup.get(currentFen) ?? normalizedLookup.get(normalizeFenKey(currentFen));
    if (!match) break;

    const moverColor = rules.turn();
    const moved = rules.makeUciMove(match.uci);
    if (!moved) {
      // Invalid or illegal conditional move: safely ignore and terminate chain
      break;
    }

    appliedMoves.push({
      uci: moved.uci,
      san: moved.san,
      fenAfter: rules.fen(),
      playedByColor: moverColor,
      matchedFenKey: match.rawKey,
    });
  }

  return {
    finalFen: rules.fen(),
    finalPgn: rules.pgn(),
    finalTurn: rules.turn(),
    appliedMoves,
    gameStatus: rules.getStatus(),
  };
}

/**
 * Marks all overdue active daily correspondence games as finished by timeout in D1.
 * Intended for both the hourly Cron Trigger (`0 * * * *`) and lazy on-demand checks.
 */
export async function enforceDailyDeadlines<
  TStmt extends DailyD1PreparedStatement = DailyD1PreparedStatement,
>(
  db: DailyD1Database<TStmt>,
  nowMs: number = Date.now(),
): Promise<number> {
  const res = await db
    .prepare(
      `UPDATE daily_games
       SET
         status = 'finished',
         result = CASE WHEN turn = 'w' THEN 'black' ELSE 'white' END,
         end_reason = 'timeout',
         deadline_at = NULL,
         updated_at = ?
       WHERE status = 'active'
         AND deadline_at IS NOT NULL
         AND deadline_at <= ?`,
    )
    .bind(nowMs, nowMs)
    .run();

  return res.meta.changes ?? 0;
}

function noStoreJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readDailyJsonBody<T extends Record<string, unknown>>(
  request: Request,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentType = request.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json.' };
  }

  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_DAILY_JSON_BYTES) {
      return { ok: false, status: 413, error: 'Request payload too large.' };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Missing JSON body.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_DAILY_JSON_BYTES) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413, error: 'Request payload too large.' };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { ok: false, status: 400, error: 'Failed to read request body.' };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed: unknown = JSON.parse(textDecoder.decode(combined));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Invalid JSON body.' };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body.' };
  }
}

function toDailyGameDto(row: DailyGameRow, viewerPlayerId: string | null): DailyGameDto {
  const turn: PieceColor = row.turn === 'b' ? 'b' : 'w';
  const status: DailyStatus =
    row.status === 'active' || row.status === 'finished' ? row.status : 'waiting';
  const variant: DailyVariant = row.variant === 'chess960' ? 'chess960' : 'standard';
  const daysPerMove: DailyDaysPerMove =
    row.days_per_move === 1 || row.days_per_move === 7 ? row.days_per_move : 3;

  const yourColor: PieceColor | null =
    viewerPlayerId && row.white_player_id === viewerPlayerId
      ? 'w'
      : viewerPlayerId && row.black_player_id === viewerPlayerId
        ? 'b'
        : null;

  const isYourTurn = status === 'active' && yourColor !== null && yourColor === turn;

  const result =
    row.result === 'white' ||
    row.result === 'black' ||
    row.result === 'draw' ||
    row.result === 'aborted'
      ? row.result
      : null;

  return {
    id: row.id,
    whitePlayerId: row.white_player_id,
    blackPlayerId: row.black_player_id,
    whiteName: row.white_name,
    blackName: row.black_name,
    variant,
    initialFen: row.initial_fen,
    fen: row.fen,
    pgn: row.pgn,
    turn,
    status,
    result,
    endReason: row.end_reason,
    daysPerMove,
    deadlineAt: row.deadline_at,
    moveCount: row.move_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    yourColor,
    isYourTurn,
  };
}

async function applyLazyDeadlineCheckForGame<
  TStmt extends DailyD1PreparedStatement = DailyD1PreparedStatement,
>(
  db: DailyD1Database<TStmt>,
  row: DailyGameRow,
  nowMs: number,
): Promise<DailyGameRow> {
  if (row.status !== 'active' || row.deadline_at === null || row.deadline_at > nowMs) {
    return row;
  }

  const winnerResult = row.turn === 'w' ? 'black' : 'white';
  await db
    .prepare(
      `UPDATE daily_games
       SET status = 'finished',
           result = ?,
           end_reason = 'timeout',
           deadline_at = NULL,
           updated_at = ?
       WHERE id = ?
         AND status = 'active'
         AND deadline_at IS NOT NULL
         AND deadline_at <= ?`,
    )
    .bind(winnerResult, nowMs, row.id, nowMs)
    .run();

  return {
    ...row,
    status: 'finished',
    result: winnerResult,
    end_reason: 'timeout',
    deadline_at: null,
    updated_at: nowMs,
  };
}

function formatPlayerLabel(player: DailyAuthPlayer): string {
  return `${player.display_name}#${player.tag}`;
}

/**
 * Main router for `/api/daily` and `/api/daily/:id/*` endpoints.
 * Requires an authenticated cloud player session for all operations.
 */
export async function handleDailyChessRequest<
  TStmt extends DailyD1PreparedStatement = DailyD1PreparedStatement,
>(
  request: Request,
  env: DailyChessEnv<TStmt>,
  player: DailyAuthPlayer | null,
): Promise<Response> {
  if (!player) {
    return noStoreJson({ error: 'Authentication required for Daily Chess.' }, 401);
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const nowMs = Date.now();

  // 1. GET /api/daily — list player's active, waiting, and recent finished daily games + myTurnCount
  if (path === '/api/daily' && method === 'GET') {
    // Lazy deadline sweep scoped to this player's active overdue games
    await env.DB.prepare(
      `UPDATE daily_games
       SET
         status = 'finished',
         result = CASE WHEN turn = 'w' THEN 'black' ELSE 'white' END,
         end_reason = 'timeout',
         deadline_at = NULL,
         updated_at = ?
       WHERE status = 'active'
         AND deadline_at IS NOT NULL
         AND deadline_at <= ?
         AND (white_player_id = ? OR black_player_id = ?)`,
    )
      .bind(nowMs, nowMs, player.id, player.id)
      .run();

    const rowsRes = await env.DB.prepare(
      `SELECT *
       FROM daily_games
       WHERE white_player_id = ? OR black_player_id = ?
       ORDER BY
         CASE status WHEN 'active' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END ASC,
         updated_at DESC
       LIMIT 50`,
    )
      .bind(player.id, player.id)
      .all<DailyGameRow>();

    const games = (rowsRes.results ?? []).map((row) => toDailyGameDto(row, player.id));
    const activeGames = games.filter((g) => g.status === 'active');
    const waitingGames = games.filter((g) => g.status === 'waiting');
    const finishedGames = games.filter((g) => g.status === 'finished');
    const myTurnCount = activeGames.filter((g) => g.isYourTurn).length;

    return noStoreJson({
      games,
      activeGames,
      waitingGames,
      finishedGames,
      myTurnCount,
    });
  }

  // 2. POST /api/daily — create a new open or direct Daily Correspondence game
  if (path === '/api/daily' && method === 'POST') {
    const parsed = await readDailyJsonBody<{
      daysPerMove?: unknown;
      variant?: unknown;
      preferredColor?: unknown;
      initialFen?: unknown;
    }>(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }
    const body = parsed.data;

    const rawDays = Number(body.daysPerMove ?? 3);
    const daysPerMove: DailyDaysPerMove =
      rawDays === 1 ? 1 : rawDays === 7 ? 7 : 3;

    const variant: DailyVariant = body.variant === 'chess960' ? 'chess960' : 'standard';

    const preferredColor =
      body.preferredColor === 'w' || body.preferredColor === 'b'
        ? body.preferredColor
        : 'random';

    // Cap open + active daily games per player to stay well within Free Tier D1 quotas
    const activeCountRow = await env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM daily_games
       WHERE (white_player_id = ? OR black_player_id = ?)
         AND status IN ('waiting', 'active')`,
    )
      .bind(player.id, player.id)
      .first<{ count: number }>();

    if ((activeCountRow?.count ?? 0) >= MAX_ACTIVE_DAILY_GAMES_PER_PLAYER) {
      return noStoreJson(
        {
          error: `Maximum of ${MAX_ACTIVE_DAILY_GAMES_PER_PLAYER} active or waiting daily games reached.`,
        },
        429,
      );
    }

    let initialFen = STARTING_FEN;
    if (typeof body.initialFen === 'string' && body.initialFen.trim().length > 0) {
      const candidate = body.initialFen.trim();
      if (candidate.length > 128) {
        return noStoreJson({ error: 'Initial FEN exceeds maximum length.' }, 400);
      }
      const validator = new ChessRules();
      if (!validator.loadFen(candidate)) {
        return noStoreJson({ error: 'Invalid initial FEN.' }, 400);
      }
      initialFen = validator.fen();
    } else if (variant === 'chess960') {
      initialFen = generateRandomChess960Fen();
    }

    const startRules = new ChessRules(initialFen);
    const initialTurn = startRules.turn();

    const creatorColor: PieceColor =
      preferredColor === 'w' || preferredColor === 'b'
        ? preferredColor
        : (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 0
          ? 'w'
          : 'b';

    const creatorLabel = formatPlayerLabel(player);
    const whitePlayerId = creatorColor === 'w' ? player.id : null;
    const blackPlayerId = creatorColor === 'b' ? player.id : null;
    const whiteName = creatorColor === 'w' ? creatorLabel : '';
    const blackName = creatorColor === 'b' ? creatorLabel : '';

    let createdId: string | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidateId = generateRoomCode(8);
      try {
        await env.DB.prepare(
          `INSERT INTO daily_games (
            id, white_player_id, black_player_id, white_name, black_name,
            variant, initial_fen, fen, pgn, turn, status,
            result, end_reason, days_per_move, deadline_at,
            move_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, 'waiting', NULL, NULL, ?, NULL, 0, ?, ?)`,
        )
          .bind(
            candidateId,
            whitePlayerId,
            blackPlayerId,
            whiteName,
            blackName,
            variant,
            initialFen,
            initialFen,
            initialTurn,
            daysPerMove,
            nowMs,
            nowMs,
          )
          .run();
        createdId = candidateId;
        break;
      } catch {
        // Retry on rare ID collision
      }
    }

    if (!createdId) {
      return noStoreJson({ error: 'Unable to create daily game. Please retry.' }, 503);
    }

    const row: DailyGameRow = {
      id: createdId,
      white_player_id: whitePlayerId,
      black_player_id: blackPlayerId,
      white_name: whiteName,
      black_name: blackName,
      variant,
      initial_fen: initialFen,
      fen: initialFen,
      pgn: '',
      turn: initialTurn,
      status: 'waiting',
      result: null,
      end_reason: null,
      days_per_move: daysPerMove,
      deadline_at: null,
      move_count: 0,
      created_at: nowMs,
      updated_at: nowMs,
    };

    return noStoreJson(
      {
        game: toDailyGameDto(row, player.id),
        invitePath: `/arena?daily=${createdId}`,
      },
      201,
    );
  }

  // Match `/api/daily/:id` and `/api/daily/:id/:action`
  const subMatch = /^\/api\/daily\/([A-Za-z0-9_-]{4,64})(?:\/(join|move|conditionals|resign))?$/.exec(
    path,
  );
  if (!subMatch) {
    return noStoreJson({ error: 'Daily Chess route not found.' }, 404);
  }

  const gameId = subMatch[1];
  const action = subMatch[2] ?? '';
  if (!DAILY_ID_REGEX.test(gameId)) {
    return noStoreJson({ error: 'Invalid daily game ID.' }, 400);
  }

  const rawGame = await env.DB.prepare('SELECT * FROM daily_games WHERE id = ? LIMIT 1')
    .bind(gameId)
    .first<DailyGameRow>();

  if (!rawGame) {
    return noStoreJson({ error: 'Daily game not found.' }, 404);
  }

  // 3. GET /api/daily/:id — returns game + moves + current player's own conditional move entries
  if (action === '' && method === 'GET') {
    const gameRow = await applyLazyDeadlineCheckForGame(env.DB, rawGame, nowMs);

    const [movesRes, condRes] = await Promise.all([
      env.DB.prepare(
        `SELECT game_id, ply, uci, san, fen_after, played_by, played_at
         FROM daily_moves
         WHERE game_id = ?
         ORDER BY ply ASC`,
      )
        .bind(gameId)
        .all<DailyMoveRow>(),
      env.DB.prepare(
        `SELECT game_id, player_id, fen_key, reply_uci, created_at
         FROM daily_conditionals
         WHERE game_id = ? AND player_id = ?
         ORDER BY created_at ASC`,
      )
        .bind(gameId, player.id)
        .all<DailyConditionalRow>(),
    ]);

    const gameDto = toDailyGameDto(gameRow, player.id);

    return noStoreJson({
      game: gameDto,
      moves: (movesRes.results ?? []).map((m) => ({
        ply: m.ply,
        uci: m.uci,
        san: m.san,
        fenAfter: m.fen_after,
        playedBy: m.played_by,
        playedAt: m.played_at,
      })),
      conditionals: (condRes.results ?? []).map((c) => ({
        fenKey: c.fen_key,
        replyUci: c.reply_uci,
        createdAt: c.created_at,
      })),
      yourColor: gameDto.yourColor,
    });
  }

  // 4. POST /api/daily/:id/join — claim open seat in a waiting challenge and start deadline clock
  if (action === 'join' && method === 'POST') {
    if (rawGame.status !== 'waiting') {
      return noStoreJson({ error: 'This daily game is no longer waiting for an opponent.' }, 409);
    }
    if (rawGame.white_player_id === player.id || rawGame.black_player_id === player.id) {
      return noStoreJson({ error: 'You cannot join your own daily challenge.' }, 400);
    }

    const joiningAsWhite = rawGame.white_player_id === null;
    const joiningAsBlack = !joiningAsWhite && rawGame.black_player_id === null;
    if (!joiningAsWhite && !joiningAsBlack) {
      return noStoreJson({ error: 'Both seats are already occupied.' }, 409);
    }

    const joinerLabel = formatPlayerLabel(player);
    const deadlineAt = nowMs + rawGame.days_per_move * MS_PER_DAY;

    const updateRes = joiningAsWhite
      ? await env.DB.prepare(
          `UPDATE daily_games
           SET white_player_id = ?,
               white_name = ?,
               status = 'active',
               deadline_at = ?,
               updated_at = ?
           WHERE id = ?
             AND status = 'waiting'
             AND white_player_id IS NULL`,
        )
          .bind(player.id, joinerLabel, deadlineAt, nowMs, gameId)
          .run()
      : await env.DB.prepare(
          `UPDATE daily_games
           SET black_player_id = ?,
               black_name = ?,
               status = 'active',
               deadline_at = ?,
               updated_at = ?
           WHERE id = ?
             AND status = 'waiting'
             AND black_player_id IS NULL`,
        )
          .bind(player.id, joinerLabel, deadlineAt, nowMs, gameId)
          .run();

    if ((updateRes.meta.changes ?? 0) === 0) {
      return noStoreJson({ error: 'Another player already joined this challenge.' }, 409);
    }

    const updatedRow: DailyGameRow = {
      ...rawGame,
      white_player_id: joiningAsWhite ? player.id : rawGame.white_player_id,
      black_player_id: joiningAsBlack ? player.id : rawGame.black_player_id,
      white_name: joiningAsWhite ? joinerLabel : rawGame.white_name,
      black_name: joiningAsBlack ? joinerLabel : rawGame.black_name,
      status: 'active',
      deadline_at: deadlineAt,
      updated_at: nowMs,
    };

    const gameDto = toDailyGameDto(updatedRow, player.id);
    return noStoreJson({
      game: gameDto,
      yourColor: gameDto.yourColor,
    });
  }

  // 5. POST /api/daily/:id/move — validate move, evaluate conditional chain, persist atomically in D1 batch
  if (action === 'move' && method === 'POST') {
    const gameRow = await applyLazyDeadlineCheckForGame(env.DB, rawGame, nowMs);
    if (gameRow.status !== 'active') {
      return noStoreJson(
        {
          error:
            gameRow.end_reason === 'timeout'
              ? 'This daily game already ended by timeout.'
              : 'This daily game is not active.',
          game: toDailyGameDto(gameRow, player.id),
        },
        409,
      );
    }

    const activeTurn: PieceColor = gameRow.turn === 'b' ? 'b' : 'w';
    const expectedPlayerId =
      activeTurn === 'w' ? gameRow.white_player_id : gameRow.black_player_id;
    if (expectedPlayerId !== player.id) {
      return noStoreJson({ error: 'It is not your turn in this daily game.' }, 403);
    }

    const parsed = await readDailyJsonBody<{
      uci?: unknown;
      from?: unknown;
      to?: unknown;
      promotion?: unknown;
    }>(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }
    const body = parsed.data;

    let moveUci = '';
    if (typeof body.uci === 'string' && body.uci.trim().length >= 4) {
      moveUci = body.uci.trim().toLowerCase();
    } else if (typeof body.from === 'string' && typeof body.to === 'string') {
      const promo =
        typeof body.promotion === 'string' ? body.promotion.trim().toLowerCase() : '';
      moveUci = `${body.from.trim().toLowerCase()}${body.to.trim().toLowerCase()}${promo}`;
    }

    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(moveUci)) {
      return noStoreJson({ error: 'Invalid UCI move format.' }, 400);
    }

    const rules = new ChessRules();
    const loaded =
      gameRow.pgn && gameRow.pgn.trim().length > 0
        ? rules.loadPgn(gameRow.pgn) || rules.loadFen(gameRow.fen)
        : rules.loadFen(gameRow.fen);
    if (!loaded) {
      return noStoreJson({ error: 'Failed to reconstruct game position.' }, 500);
    }

    const playerMove = rules.makeUciMove(moveUci);
    if (!playerMove) {
      return noStoreJson({ error: 'Illegal move.' }, 400);
    }

    const afterPlayerFen = rules.fen();
    const afterPlayerPgn = rules.pgn();
    const afterPlayerTurn = rules.turn();
    const afterPlayerStatus = rules.getStatus();

    // Evaluate pre-programmed conditional replies only if the game continues after the player's move
    let chainResult: ConditionalChainResult = {
      finalFen: afterPlayerFen,
      finalPgn: afterPlayerPgn,
      finalTurn: afterPlayerTurn,
      appliedMoves: [],
      gameStatus: afterPlayerStatus,
    };

    if (!afterPlayerStatus.over) {
      const condRowsRes = await env.DB.prepare(
        `SELECT player_id, fen_key, reply_uci
         FROM daily_conditionals
         WHERE game_id = ?`,
      )
        .bind(gameId)
        .all<{ player_id: string; fen_key: string; reply_uci: string }>();

      const validCondMap = new Map<string, string>();
      for (const row of condRowsRes.results ?? []) {
        const fenTurn = row.fen_key.trim().split(/\s+/)[1];
        const ownerMatchesTurn =
          (fenTurn === 'w' && row.player_id === gameRow.white_player_id) ||
          (fenTurn === 'b' && row.player_id === gameRow.black_player_id);
        if (ownerMatchesTurn) {
          validCondMap.set(row.fen_key, row.reply_uci);
        }
      }

      if (validCondMap.size > 0) {
        chainResult = evaluateConditionalChain(
          afterPlayerFen,
          validCondMap,
          MAX_CONDITIONAL_CHAIN,
          afterPlayerPgn,
        );
      }
    }

    const finalOver = chainResult.gameStatus.over;
    const nextStatus: DailyStatus = finalOver ? 'finished' : 'active';
    const nextResult: 'white' | 'black' | 'draw' | null = finalOver
      ? chainResult.gameStatus.winner === 'w'
        ? 'white'
        : chainResult.gameStatus.winner === 'b'
          ? 'black'
          : 'draw'
      : null;
    const nextEndReason: string | null = finalOver
      ? chainResult.gameStatus.type ?? 'draw'
      : null;
    const nextDeadlineAt: number | null = finalOver
      ? null
      : nowMs + gameRow.days_per_move * MS_PER_DAY;
    const nextMoveCount = gameRow.move_count + 1 + chainResult.appliedMoves.length;

    const batchStatements: TStmt[] = [];

    // 1. Insert the human player's move (PRIMARY KEY (game_id, ply) guards against duplicate concurrent plies)
    const firstPly = gameRow.move_count + 1;
    batchStatements.push(
      env.DB.prepare(
        `INSERT INTO daily_moves (game_id, ply, uci, san, fen_after, played_by, played_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(gameId, firstPly, playerMove.uci, playerMove.san, afterPlayerFen, player.id, nowMs),
    );

    // 2. Insert each automatically triggered conditional reply and clean up consumed conditional rows
    for (let i = 0; i < chainResult.appliedMoves.length; i++) {
      const reply = chainResult.appliedMoves[i];
      const replyPly = firstPly + 1 + i;
      const replyOwnerId =
        reply.playedByColor === 'w'
          ? gameRow.white_player_id ?? player.id
          : gameRow.black_player_id ?? player.id;

      batchStatements.push(
        env.DB.prepare(
          `INSERT INTO daily_moves (game_id, ply, uci, san, fen_after, played_by, played_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).bind(gameId, replyPly, reply.uci, reply.san, reply.fenAfter, replyOwnerId, nowMs),
      );

      batchStatements.push(
        env.DB.prepare(
          `DELETE FROM daily_conditionals
           WHERE game_id = ? AND player_id = ? AND fen_key = ?`,
        ).bind(gameId, replyOwnerId, reply.matchedFenKey),
      );
    }

    // 3. Atomically update daily_games state and deadline
    batchStatements.push(
      env.DB.prepare(
        `UPDATE daily_games
         SET fen = ?,
             pgn = ?,
             turn = ?,
             status = ?,
             result = ?,
             end_reason = ?,
             deadline_at = ?,
             move_count = ?,
             updated_at = ?
         WHERE id = ?
           AND status = 'active'
           AND move_count = ?`,
      ).bind(
        chainResult.finalFen,
        chainResult.finalPgn,
        chainResult.finalTurn,
        nextStatus,
        nextResult,
        nextEndReason,
        nextDeadlineAt,
        nextMoveCount,
        nowMs,
        gameId,
        gameRow.move_count,
      ),
    );

    try {
      await env.DB.batch(batchStatements);
    } catch {
      return noStoreJson(
        { error: 'Concurrent move conflict detected. Please refresh the game state.' },
        409,
      );
    }

    const updatedRow: DailyGameRow = {
      ...gameRow,
      fen: chainResult.finalFen,
      pgn: chainResult.finalPgn,
      turn: chainResult.finalTurn,
      status: nextStatus,
      result: nextResult,
      end_reason: nextEndReason,
      deadline_at: nextDeadlineAt,
      move_count: nextMoveCount,
      updated_at: nowMs,
    };

    return noStoreJson({
      game: toDailyGameDto(updatedRow, player.id),
      appliedMove: {
        ply: firstPly,
        uci: playerMove.uci,
        san: playerMove.san,
        fenAfter: afterPlayerFen,
        playedBy: player.id,
        playedAt: nowMs,
      },
      conditionalReplies: chainResult.appliedMoves.map((m, idx) => ({
        ply: firstPly + 1 + idx,
        uci: m.uci,
        san: m.san,
        fenAfter: m.fenAfter,
        playedBy:
          m.playedByColor === 'w'
            ? gameRow.white_player_id ?? player.id
            : gameRow.black_player_id ?? player.id,
        playedAt: nowMs,
      })),
      movesCount: nextMoveCount,
    });
  }

  // 6. PUT /api/daily/:id/conditionals — replace current player's conditional move tree (max 20)
  if (action === 'conditionals' && method === 'PUT') {
    const isWhite = rawGame.white_player_id === player.id;
    const isBlack = rawGame.black_player_id === player.id;
    if (!isWhite && !isBlack) {
      return noStoreJson({ error: 'Only game participants may configure conditionals.' }, 403);
    }
    if (rawGame.status === 'finished') {
      return noStoreJson({ error: 'Cannot update conditionals on a finished game.' }, 409);
    }

    const parsed = await readDailyJsonBody<{ conditionals?: unknown }>(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }

    if (!Array.isArray(parsed.data.conditionals)) {
      return noStoreJson({ error: 'conditionals must be an array.' }, 400);
    }

    if (parsed.data.conditionals.length > MAX_CONDITIONALS_PER_PLAYER) {
      return noStoreJson(
        { error: `Maximum of ${MAX_CONDITIONALS_PER_PLAYER} conditional moves allowed per game.` },
        400,
      );
    }

    const playerColor: PieceColor = isWhite ? 'w' : 'b';
    const deduped = new Map<string, string>();

    for (const rawEntry of parsed.data.conditionals) {
      if (!rawEntry || typeof rawEntry !== 'object') {
        return noStoreJson({ error: 'Each conditional entry must be an object.' }, 400);
      }
      const entry = rawEntry as { fenKey?: unknown; replyUci?: unknown };
      if (typeof entry.fenKey !== 'string' || typeof entry.replyUci !== 'string') {
        return noStoreJson({ error: 'Each conditional requires string fenKey and replyUci.' }, 400);
      }

      const rawFen = entry.fenKey.trim();
      const rawUci = entry.replyUci.trim().toLowerCase();
      if (rawFen.length === 0 || rawFen.length > 128) {
        return noStoreJson({ error: 'Conditional fenKey is empty or exceeds 128 characters.' }, 400);
      }
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(rawUci)) {
        return noStoreJson({ error: `Invalid conditional replyUci "${rawUci}".` }, 400);
      }

      const normalizedKey = normalizeFenKey(rawFen);
      const testFen = `${normalizedKey} 0 1`;
      const validator = new ChessRules();
      if (!validator.loadFen(testFen)) {
        return noStoreJson({ error: 'Conditional fenKey is not a valid chess position.' }, 400);
      }
      if (validator.turn() !== playerColor) {
        return noStoreJson(
          { error: 'Conditional positions must have your side to move.' },
          400,
        );
      }
      const checkedMove = validator.makeUciMove(rawUci);
      if (!checkedMove) {
        return noStoreJson(
          { error: `Conditional move "${rawUci}" is illegal in the specified position.` },
          400,
        );
      }

      deduped.set(normalizedKey, checkedMove.uci);
    }

    const statements: TStmt[] = [
      env.DB.prepare(
        'DELETE FROM daily_conditionals WHERE game_id = ? AND player_id = ?',
      ).bind(gameId, player.id),
    ];

    const savedList: Array<{ fenKey: string; replyUci: string; createdAt: number }> = [];
    for (const [fenKey, replyUci] of deduped) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO daily_conditionals (game_id, player_id, fen_key, reply_uci, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(gameId, player.id, fenKey, replyUci, nowMs),
      );
      savedList.push({ fenKey, replyUci, createdAt: nowMs });
    }

    await env.DB.batch(statements);

    return noStoreJson({
      ok: true,
      count: savedList.length,
      conditionals: savedList,
    });
  }

  // 7. POST /api/daily/:id/resign — resign active daily game (or cancel own waiting challenge)
  if (action === 'resign' && method === 'POST') {
    const isWhite = rawGame.white_player_id === player.id;
    const isBlack = rawGame.black_player_id === player.id;
    if (!isWhite && !isBlack) {
      return noStoreJson({ error: 'Only game participants may resign.' }, 403);
    }

    const gameRow = await applyLazyDeadlineCheckForGame(env.DB, rawGame, nowMs);
    if (gameRow.status === 'finished') {
      return noStoreJson({ game: toDailyGameDto(gameRow, player.id) });
    }

    const nextResult: 'white' | 'black' | 'aborted' =
      gameRow.status === 'waiting' ? 'aborted' : isWhite ? 'black' : 'white';
    const nextEndReason = gameRow.status === 'waiting' ? 'cancelled' : 'resign';

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE daily_games
         SET status = 'finished',
             result = ?,
             end_reason = ?,
             deadline_at = NULL,
             updated_at = ?
         WHERE id = ? AND status != 'finished'`,
      ).bind(nextResult, nextEndReason, nowMs, gameId),
      env.DB.prepare('DELETE FROM daily_conditionals WHERE game_id = ?').bind(gameId),
    ]);

    const updatedRow: DailyGameRow = {
      ...gameRow,
      status: 'finished',
      result: nextResult,
      end_reason: nextEndReason,
      deadline_at: null,
      updated_at: nowMs,
    };

    return noStoreJson({
      game: toDailyGameDto(updatedRow, player.id),
    });
  }

  return noStoreJson({ error: 'Method not allowed for Daily Chess route.' }, 405);
}

// Re-export PromotionPiece type usage check if needed by callers
export type { PromotionPiece };
