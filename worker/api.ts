/**
 * HTTP & WebSocket API router for ELOQUEST Cloudflare Worker.
 */

import { ChessRules } from '../src/core/chess/ChessRules';
import {
  getSpeedBucket,
  type MatchmakingSpeedBucket,
} from '../src/core/cloud/MatchmakingClient';
import { handleCoachSummaryRequest } from './coach-ai';
import { generateRoomCode } from './crypto';
import { handleDailyChessRequest } from './daily-chess';
import type { MatchVariant, RoomInfoDto } from './match-room';
import {
  assertSameOrigin,
  clearSessionCookieHeaders,
  isGoogleAuthConfigured,
  readSessionClaims,
  resolveRequestOrigin,
  verifyGoogleCredentialRequest,
} from './oauth';
import {
  CHECKIN_MIN_INTERVAL_MS,
  getIsoWeekKey,
  isValidDisplayNameInput,
  sanitizeDisplayName,
  validateCheckinDelta,
  type IncomingCheckinPayload,
} from './validation';

export { assertSameOrigin };

const MAX_JSON_BODY_BYTES = 16_384;
const SAFE_WS_HANDSHAKE_HEADERS = [
  'Upgrade',
  'Connection',
  'Sec-WebSocket-Key',
  'Sec-WebSocket-Version',
  'Sec-WebSocket-Extensions',
  'Sec-WebSocket-Protocol',
] as const;

export interface PlayerRow {
  id: string;
  display_name: string;
  display_name_lower: string;
  tag: string;
  training_elo: number;
  training_rd: number;
  pvp_elo: number;
  pvp_rd: number;
  pvp_vol?: number;
  color_balance?: number;
  bullet_elo?: number;
  blitz_elo?: number;
  rapid_elo?: number;
  xp: number;
  weekly_xp: number;
  week_key: string;
  games_played: number;
  wins: number;
  draws: number;
  losses: number;
  pvp_games: number;
  pvp_wins: number;
  pvp_draws: number;
  pvp_losses: number;
  last_checkin_at: number;
  created_at: number;
  last_active_at: number;
  session_version?: number;
}

export interface CloudPlayerDto {
  id: string;
  displayName: string;
  tag: string;
  duplicateNameCount: number;
  trainingElo: number;
  trainingRd: number;
  pvpElo: number;
  pvpRd: number;
  pvpVol: number;
  colorBalance: number;
  bulletElo: number;
  blitzElo: number;
  rapidElo: number;
  xp: number;
  weeklyXp: number;
  weekKey: string;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  pvpGames: number;
  pvpWins: number;
  pvpDraws: number;
  pvpLosses: number;
  lastCheckinAt: number;
}

type JsonReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

const textDecoder = new TextDecoder();

/**
 * Safely reads a JSON object body enforcing `application/json` Content-Type and a strict byte limit.
 */
export async function readJsonBodyWithLimit<T extends Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<JsonReadResult<T>> {
  const contentType = request.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json.' };
  }

  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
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
        if (totalBytes > maxBytes) {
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

async function toPlayerDto(db: D1Database, row: PlayerRow): Promise<CloudPlayerDto> {
  const dup = await db
    .prepare('SELECT COUNT(*) AS count FROM players WHERE display_name_lower = ?')
    .bind(row.display_name_lower)
    .first<{ count: number }>();

  const currentWeek = getIsoWeekKey();
  return {
    id: row.id,
    displayName: row.display_name,
    tag: row.tag,
    duplicateNameCount: dup?.count ?? 1,
    trainingElo: row.training_elo,
    trainingRd: row.training_rd,
    pvpElo: row.pvp_elo,
    pvpRd: row.pvp_rd,
    pvpVol: typeof row.pvp_vol === 'number' && Number.isFinite(row.pvp_vol) ? row.pvp_vol : 0.06,
    colorBalance: typeof row.color_balance === 'number' && Number.isFinite(row.color_balance) ? row.color_balance : 0,
    bulletElo: typeof row.bullet_elo === 'number' && Number.isFinite(row.bullet_elo) ? row.bullet_elo : 1200,
    blitzElo: typeof row.blitz_elo === 'number' && Number.isFinite(row.blitz_elo) ? row.blitz_elo : 1200,
    rapidElo: typeof row.rapid_elo === 'number' && Number.isFinite(row.rapid_elo) ? row.rapid_elo : 1200,
    xp: row.xp,
    weeklyXp: row.week_key === currentWeek ? row.weekly_xp : 0,
    weekKey: currentWeek,
    gamesPlayed: row.games_played,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    pvpGames: row.pvp_games,
    pvpWins: row.pvp_wins,
    pvpDraws: row.pvp_draws,
    pvpLosses: row.pvp_losses,
    lastCheckinAt: row.last_checkin_at,
  };
}

export async function getAuthenticatedPlayer(
  request: Request,
  env: Env,
): Promise<PlayerRow | null> {
  const claims = await readSessionClaims(request, env);
  if (!claims?.pid) return null;
  const row = await env.DB.prepare('SELECT * FROM players WHERE id = ? LIMIT 1')
    .bind(claims.pid)
    .first<PlayerRow>();
  if (!row) return null;
  if ((claims.sv ?? 1) !== (row.session_version ?? 1)) {
    return null;
  }
  return row;
}

const loadAuthenticatedPlayer = getAuthenticatedPlayer;

function clearSessionExtraHeaders(request: Request): Array<[string, string]> {
  return clearSessionCookieHeaders(request).map((cookie) => ['Set-Cookie', cookie]);
}

function noStoreJson(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

export async function handleApiRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Enforce same-origin check on all state-mutating endpoints (CSRF protection)
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    if (!assertSameOrigin(request, env)) {
      return noStoreJson({ error: 'Cross-origin request rejected.' }, 403);
    }
  }

  // 1. Public capability discovery (GOOGLE_CLIENT_ID is intentionally public for browser GIS)
  if (path === '/api/config' && method === 'GET') {
    const googleAuthEnabled = isGoogleAuthConfigured(env);
    return Response.json(
      {
        cloudEnabled: true,
        googleAuthEnabled,
        googleClientId: googleAuthEnabled ? env.GOOGLE_CLIENT_ID ?? null : null,
        multiplayerEnabled: true,
        dailyChessEnabled: true,
        coachAiAvailable: Boolean(env.AI && typeof env.AI.run === 'function'),
        privacyUrl: '/privacy',
        termsUrl: '/terms',
      },
      { headers: { 'Cache-Control': 'public, max-age=60' } },
    );
  }

  // 2. Optional Google GIS ID-token verification (no GOOGLE_CLIENT_SECRET required)
  if (path === '/api/auth/google/verify' && method === 'POST') {
    const parsed = await readJsonBodyWithLimit<{
      credential?: unknown;
      localName?: unknown;
    }>(request);
    if (!parsed.ok) {
      return noStoreJson({ ok: false, error: parsed.error }, parsed.status);
    }

    const outcome = await verifyGoogleCredentialRequest(request, env, parsed.data);
    if (!outcome.ok || !outcome.playerId || !outcome.cookieHeader) {
      return noStoreJson(
        { ok: false, error: outcome.error ?? 'Authentication failed' },
        outcome.httpStatus,
      );
    }

    const row = await env.DB.prepare('SELECT * FROM players WHERE id = ? LIMIT 1')
      .bind(outcome.playerId)
      .first<PlayerRow>();
    if (!row) {
      return noStoreJson({ ok: false, error: 'Player record not found' }, 500);
    }

    return noStoreJson(
      {
        ok: true,
        status: outcome.status,
        player: await toPlayerDto(env.DB, row),
      },
      200,
      { 'Set-Cookie': outcome.cookieHeader },
    );
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const player = await loadAuthenticatedPlayer(request, env);
    if (player) {
      await env.DB.prepare(
        'UPDATE players SET session_version = session_version + 1 WHERE id = ?',
      )
        .bind(player.id)
        .run();
    }
    return noStoreJson({ ok: true }, 200, clearSessionExtraHeaders(request));
  }

  // 3. Authenticated player profile
  if (path === '/api/me' && method === 'GET') {
    const player = await loadAuthenticatedPlayer(request, env);
    if (!player) {
      return noStoreJson({ authenticated: false, player: null });
    }
    return noStoreJson({
      authenticated: true,
      player: await toPlayerDto(env.DB, player),
    });
  }

  if (path === '/api/me/profile' && method === 'PATCH') {
    const player = await loadAuthenticatedPlayer(request, env);
    if (!player) {
      return noStoreJson({ error: 'Authentication required' }, 401);
    }

    const parsed = await readJsonBodyWithLimit<{ displayName?: unknown }>(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }
    const body = parsed.data;

    if (!isValidDisplayNameInput(body.displayName)) {
      return noStoreJson(
        { error: 'Display name must be between 2 and 24 characters.' },
        400,
      );
    }

    const cleanName = sanitizeDisplayName(body.displayName);
    const lower = cleanName.toLowerCase();
    const nowMs = Date.now();

    await env.DB.prepare(
      'UPDATE players SET display_name = ?, display_name_lower = ?, last_active_at = ? WHERE id = ?',
    )
      .bind(cleanName, lower, nowMs, player.id)
      .run();

    const updated: PlayerRow = {
      ...player,
      display_name: cleanName,
      display_name_lower: lower,
      last_active_at: nowMs,
    };

    return noStoreJson({
      ok: true,
      player: await toPlayerDto(env.DB, updated),
    });
  }

  // 4. Optional validated Academy / Weekly League check-in
  if (path === '/api/me/checkin' && method === 'POST') {
    const player = await loadAuthenticatedPlayer(request, env);
    if (!player) {
      return noStoreJson({ error: 'Authentication required' }, 401);
    }

    const parsed = await readJsonBodyWithLimit<
      Record<string, unknown> & Partial<IncomingCheckinPayload>
    >(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }
    const payload = parsed.data;

    const nowMs = Date.now();
    if (
      player.last_checkin_at > 0 &&
      nowMs - player.last_checkin_at < CHECKIN_MIN_INTERVAL_MS
    ) {
      return noStoreJson(
        {
          ok: true,
          throttled: true,
          player: await toPlayerDto(env.DB, player),
        },
        200,
      );
    }

    const validated = validateCheckinDelta(
      {
        trainingElo: player.training_elo,
        trainingRd: player.training_rd,
        xp: player.xp,
        weeklyXp: player.weekly_xp,
        weekKey: player.week_key,
        gamesPlayed: player.games_played,
        wins: player.wins,
        draws: player.draws,
        losses: player.losses,
        lastCheckinAt: player.last_checkin_at,
      },
      {
        trainingElo: Number(payload.trainingElo ?? player.training_elo),
        trainingRd: Number(payload.trainingRd ?? player.training_rd),
        xp: Number(payload.xp ?? player.xp),
        gamesPlayed: Number(payload.gamesPlayed ?? player.games_played),
        wins: Number(payload.wins ?? player.wins),
        draws: Number(payload.draws ?? player.draws),
        losses: Number(payload.losses ?? player.losses),
      },
      nowMs,
    );

    const updateRes = await env.DB.prepare(
      `UPDATE players SET
        training_elo = ?,
        training_rd = ?,
        xp = ?,
        weekly_xp = ?,
        week_key = ?,
        games_played = ?,
        wins = ?,
        draws = ?,
        losses = ?,
        last_checkin_at = ?,
        last_active_at = ?
      WHERE id = ?
        AND (last_checkin_at = 0 OR ? - last_checkin_at >= ?)`,
    )
      .bind(
        validated.trainingElo,
        validated.trainingRd,
        validated.xp,
        validated.weeklyXp,
        validated.weekKey,
        validated.gamesPlayed,
        validated.wins,
        validated.draws,
        validated.losses,
        nowMs,
        nowMs,
        player.id,
        nowMs,
        CHECKIN_MIN_INTERVAL_MS,
      )
      .run();

    if ((updateRes.meta.changes ?? 0) === 0) {
      const latest =
        (await env.DB.prepare('SELECT * FROM players WHERE id = ? LIMIT 1')
          .bind(player.id)
          .first<PlayerRow>()) ?? player;
      return noStoreJson(
        {
          ok: true,
          throttled: true,
          player: await toPlayerDto(env.DB, latest),
        },
        200,
      );
    }

    const updated: PlayerRow = {
      ...player,
      training_elo: validated.trainingElo,
      training_rd: validated.trainingRd,
      xp: validated.xp,
      weekly_xp: validated.weeklyXp,
      week_key: validated.weekKey,
      games_played: validated.gamesPlayed,
      wins: validated.wins,
      draws: validated.draws,
      losses: validated.losses,
      last_checkin_at: nowMs,
      last_active_at: nowMs,
    };

    return noStoreJson({
      ok: true,
      clamped: validated.clamped,
      note: validated.note,
      xpAwarded: validated.xpAwardedThisCheckin,
      player: await toPlayerDto(env.DB, updated),
    });
  }

  // 5. 1-Click Cloud Account Hard Deletion (Right to Erasure)
  if (path === '/api/account' && method === 'DELETE') {
    const player = await loadAuthenticatedPlayer(request, env);
    if (!player) {
      return noStoreJson({ ok: true }, 200, clearSessionExtraHeaders(request));
    }

    // Foreign key cascades delete auth_identities and null out player refs in pvp_matches;
    // also remove daily conditionals and anonymize daily correspondence seat refs.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM daily_conditionals WHERE player_id = ?').bind(player.id),
      env.DB.prepare(
        "UPDATE daily_games SET white_player_id = NULL, white_name = 'Deleted player' WHERE white_player_id = ?",
      ).bind(player.id),
      env.DB.prepare(
        "UPDATE daily_games SET black_player_id = NULL, black_name = 'Deleted player' WHERE black_player_id = ?",
      ).bind(player.id),
      env.DB.prepare('DELETE FROM auth_identities WHERE player_id = ?').bind(player.id),
      env.DB.prepare('DELETE FROM players WHERE id = ?').bind(player.id),
    ]);

    console.log(JSON.stringify({ message: 'cloud_account_deleted', playerId: player.id }));

    return noStoreJson(
      { ok: true, deleted: true },
      200,
      clearSessionExtraHeaders(request),
    );
  }

  // 6. Hybrid Leaderboard (Weekly Academy XP + Server-Verified Online PvP Elo)
  if (path === '/api/leaderboard' && method === 'GET') {
    const board = url.searchParams.get('board') === 'pvp' ? 'pvp' : 'weekly';
    const currentWeek = getIsoWeekKey();
    const viewer = await loadAuthenticatedPlayer(request, env);

    if (board === 'pvp') {
      const result = await env.DB.prepare(
        `SELECT id, display_name, tag, pvp_elo, pvp_rd, pvp_games, pvp_wins, pvp_draws, pvp_losses
         FROM players
         WHERE pvp_games > 0
         ORDER BY pvp_elo DESC, pvp_games DESC
         LIMIT 50`,
      ).all<{
        id: string;
        display_name: string;
        tag: string;
        pvp_elo: number;
        pvp_rd: number;
        pvp_games: number;
        pvp_wins: number;
        pvp_draws: number;
        pvp_losses: number;
      }>();

      const entries = (result.results ?? []).map((r, index) => ({
        rank: index + 1,
        id: `${r.display_name}#${r.tag}`,
        displayName: r.display_name,
        tag: r.tag,
        rating: r.pvp_elo,
        ratingDeviation: r.pvp_rd,
        xp: 0,
        games: r.pvp_games,
        wins: r.pvp_wins,
        draws: r.pvp_draws,
        losses: r.pvp_losses,
        isCurrentUser: viewer?.id === r.id,
        verified: true,
      }));

      return Response.json(
        {
          board: 'pvp',
          weekKey: currentWeek,
          entries,
        },
        {
          headers: {
            'Cache-Control': viewer ? 'private, no-store' : 'public, max-age=60',
            Vary: 'Cookie',
          },
        },
      );
    }

    const result = await env.DB.prepare(
      `SELECT id, display_name, tag, training_elo, xp, weekly_xp, games_played
       FROM players
       WHERE week_key = ?
       ORDER BY weekly_xp DESC, training_elo DESC
       LIMIT 50`,
    )
      .bind(currentWeek)
      .all<{
        id: string;
        display_name: string;
        tag: string;
        training_elo: number;
        xp: number;
        weekly_xp: number;
        games_played: number;
      }>();

    const entries = (result.results ?? []).map((r, index) => ({
      rank: index + 1,
      id: `${r.display_name}#${r.tag}`,
      displayName: r.display_name,
      tag: r.tag,
      rating: r.training_elo,
      xp: r.weekly_xp,
      totalXp: r.xp,
      games: r.games_played,
      isCurrentUser: viewer?.id === r.id,
      verified: false,
    }));

    return Response.json(
      {
        board: 'weekly',
        weekKey: currentWeek,
        entries,
      },
      {
        headers: {
          'Cache-Control': viewer ? 'private, no-store' : 'public, max-age=60',
          Vary: 'Cookie',
        },
      },
    );
  }

  // 7. Real-Time Multiplayer Room Creation (Durable Object)
  if ((path === '/api/rooms' || path === '/api/matches') && method === 'POST') {
    const parsed = await readJsonBodyWithLimit<{
      timeControlLabel?: string;
      baseSeconds?: number;
      incrementSeconds?: number;
      hostColorPref?: 'w' | 'b' | 'random';
      rated?: boolean;
      guestName?: string;
      variant?: MatchVariant;
      initialFen?: string;
    }>(request);
    if (!parsed.ok) {
      return noStoreJson({ error: parsed.error }, parsed.status);
    }
    const body = parsed.data;

    const player = await loadAuthenticatedPlayer(request, env);
    const baseSeconds = Math.max(0, Math.min(3600, Math.round(Number(body.baseSeconds ?? 600))));
    const incrementSeconds = Math.max(0, Math.min(60, Math.round(Number(body.incrementSeconds ?? 0))));
    const timeControlLabel =
      typeof body.timeControlLabel === 'string' && body.timeControlLabel.trim().length > 0
        ? body.timeControlLabel.trim().slice(0, 24)
        : baseSeconds === 0
          ? 'Unlimited'
          : `${Math.round(baseSeconds / 60)}+${incrementSeconds}`;

    const hostColorPref: 'w' | 'b' | 'random' =
      body.hostColorPref === 'w' || body.hostColorPref === 'b' ? body.hostColorPref : 'random';
    const variant: MatchVariant =
      body.variant === 'chess960'
        ? 'chess960'
        : body.variant === 'fog_of_war'
          ? 'fog_of_war'
          : 'standard';

    let initialFen: string | undefined;
    if (typeof body.initialFen === 'string' && body.initialFen.trim().length > 0) {
      const candidateFen = body.initialFen.trim();
      if (candidateFen.length > 128) {
        return noStoreJson({ error: 'Initial FEN exceeds maximum length.' }, 400);
      }
      const validator = new ChessRules();
      if (!validator.loadFen(candidateFen)) {
        return noStoreJson({ error: 'Invalid initial FEN.' }, 400);
      }
      initialFen = validator.fen();
    }

    // Only allow rated PvP rooms when created by an authenticated cloud player
    const rated = Boolean(body.rated && player);

    let createdRoom: RoomInfoDto | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateRoomCode(6);
      const stub = env.MATCH_ROOM.getByName(code);
      const result = await stub.initializeRoom({
        roomCode: code,
        timeControlLabel,
        baseSeconds,
        incrementSeconds,
        hostColorPref,
        rated,
        variant,
        initialFen,
        creatorDisplayName: player
          ? player.display_name
          : sanitizeDisplayName(body.guestName),
        creatorTag: player?.tag ?? null,
      });
      if (result.created) {
        createdRoom = result.room;
        break;
      }
      if (!result.alreadyExists) {
        return noStoreJson({ error: result.error ?? 'Failed to initialize room.' }, 400);
      }
    }

    if (!createdRoom) {
      return noStoreJson(
        { error: 'Unable to allocate a unique room code. Please try again.' },
        503,
      );
    }

    const origin = resolveRequestOrigin(request, env);
    return noStoreJson({
      ...createdRoom,
      inviteUrl: `${origin}/play/${createdRoom.roomCode}`,
    });
  }

  // 8. Live Matchmaking Queue WebSocket (sharded by bullet | blitz | rapid Durable Object)
  if (path === '/api/matchmaking/ws' && method === 'GET') {
    if (!assertSameOrigin(request, env)) {
      return new Response('Cross-origin WebSocket rejected', { status: 403 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const rawBucket = url.searchParams.get('bucket')?.toLowerCase();
    let speedBucket: MatchmakingSpeedBucket;
    if (rawBucket === 'bullet' || rawBucket === 'blitz' || rawBucket === 'rapid') {
      speedBucket = rawBucket;
    } else {
      const baseSecParam = Number(url.searchParams.get('baseSeconds'));
      speedBucket =
        Number.isFinite(baseSecParam) && baseSecParam > 0
          ? getSpeedBucket(baseSecParam)
          : 'blitz';
    }

    const player = await loadAuthenticatedPlayer(request, env);
    const guestName = sanitizeDisplayName(url.searchParams.get('name'));

    const forwardUrl = new URL(request.url);
    forwardUrl.pathname = '/ws';
    forwardUrl.search = '';

    const forwardHeaders = new Headers();
    for (const headerName of SAFE_WS_HANDSHAKE_HEADERS) {
      const value = request.headers.get(headerName);
      if (value !== null) {
        forwardHeaders.set(headerName, value);
      }
    }
    if (player) {
      forwardHeaders.set('X-Eq-Authenticated', '1');
      forwardHeaders.set('X-Eq-Player-Id', player.id);
      forwardHeaders.set('X-Eq-Display-Name', player.display_name);
      forwardHeaders.set('X-Eq-Tag', player.tag);
      forwardHeaders.set('X-Eq-Pvp-Elo', String(player.pvp_elo));
      forwardHeaders.set('X-Eq-Pvp-Rd', String(player.pvp_rd));
      forwardHeaders.set('X-Eq-Pvp-Games', String(player.pvp_games));
      forwardHeaders.set('X-Eq-Color-Balance', String(player.color_balance ?? 0));
      forwardHeaders.set('X-Eq-Bullet-Elo', String(player.bullet_elo ?? player.pvp_elo));
      forwardHeaders.set('X-Eq-Blitz-Elo', String(player.blitz_elo ?? player.pvp_elo));
      forwardHeaders.set('X-Eq-Rapid-Elo', String(player.rapid_elo ?? player.pvp_elo));
    } else {
      forwardHeaders.set('X-Eq-Authenticated', '0');
      forwardHeaders.set('X-Eq-Display-Name', guestName);
    }

    const queueStub = env.MATCHMAKING_QUEUE.getByName(speedBucket);
    return queueStub.fetch(new Request(forwardUrl.toString(), { headers: forwardHeaders }));
  }

  // 9. Room info & WebSocket upgrade
  const roomMatch = /^\/api\/rooms\/([A-Z0-9]{4,10})\/(info|ws)$/i.exec(path);
  if (roomMatch) {
    const code = roomMatch[1].toUpperCase();
    const action = roomMatch[2].toLowerCase();
    const stub = env.MATCH_ROOM.getByName(code);

    if (action === 'info' && method === 'GET') {
      const info = await stub.getRoomInfo();
      if (!info) {
        return noStoreJson({ error: 'Room not found or expired' }, 404);
      }
      return noStoreJson(info);
    }

    if (action === 'ws' && method === 'GET') {
      if (!assertSameOrigin(request, env)) {
        return new Response('Cross-origin WebSocket rejected', { status: 403 });
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const player = await loadAuthenticatedPlayer(request, env);
      const guestName = sanitizeDisplayName(url.searchParams.get('name'));
      const reclaiming = url.searchParams.get('reclaiming') === '1';

      // Build clean WebSocket upgrade headers — never forward client-supplied X-Eq-* or secret query params
      const forwardUrl = new URL(request.url);
      forwardUrl.pathname = '/ws';
      forwardUrl.search = '';

      const forwardHeaders = new Headers();
      for (const headerName of SAFE_WS_HANDSHAKE_HEADERS) {
        const value = request.headers.get(headerName);
        if (value !== null) {
          forwardHeaders.set(headerName, value);
        }
      }
      forwardHeaders.set('X-Eq-Room-Code', code);
      forwardHeaders.set('X-Eq-Reclaiming', reclaiming ? '1' : '0');
      if (player) {
        forwardHeaders.set('X-Eq-Authenticated', '1');
        forwardHeaders.set('X-Eq-Player-Id', player.id);
        forwardHeaders.set('X-Eq-Display-Name', player.display_name);
        forwardHeaders.set('X-Eq-Tag', player.tag);
        forwardHeaders.set('X-Eq-Pvp-Elo', String(player.pvp_elo));
        forwardHeaders.set('X-Eq-Pvp-Rd', String(player.pvp_rd));
        forwardHeaders.set('X-Eq-Pvp-Games', String(player.pvp_games));
      } else {
        forwardHeaders.set('X-Eq-Authenticated', '0');
        forwardHeaders.set('X-Eq-Display-Name', guestName);
      }

      return stub.fetch(new Request(forwardUrl.toString(), { headers: forwardHeaders }));
    }
  }

  // 10. Stateless D1 Daily (Correspondence) Chess & Conditional Move Trees (Zero Email, Zero PII)
  if (path === '/api/daily' || path.startsWith('/api/daily/')) {
    const player = await loadAuthenticatedPlayer(request, env);
    return handleDailyChessRequest(request, env, player);
  }

  // 11. Opt-in strictly capped Cloudflare Workers AI post-game coach summary
  if (path === '/api/coach/summary' && method === 'POST') {
    const player = await loadAuthenticatedPlayer(request, env);
    return handleCoachSummaryRequest(request, env, player);
  }

  return noStoreJson({ error: 'API route not found' }, 404);
}
