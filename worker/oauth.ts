/**
 * Optional Google Identity Services (GIS) ID-Token Authentication with Server-Side RS256 JWKS Verification.
 *
 * - Requires ONLY public `GOOGLE_CLIENT_ID` (NO `GOOGLE_CLIENT_SECRET` needed!).
 * - Cryptographically verifies Google's RS256 JWT signature against Google's public JWKS on the Worker.
 * - Immediately discards any email/name/avatar claims in memory — stores ONLY `HMAC-SHA256(IDENTITY_PEPPER, 'google:' + sub)`.
 * - Issues a signed `HttpOnly; Secure; SameSite=Strict` `__Host-eq_session` cookie (with server-side `session_version` revocation).
 */

import {
  assertSameOrigin,
  clearSessionCookieHeaders,
  createSessionCookieHeader,
  generatePlayerTag,
  getSessionCookieName,
  hmacSha256Hex,
  LEGACY_SESSION_COOKIE_NAME,
  readSessionClaims,
  resolveRequestOrigin,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  type SessionClaims,
} from './crypto';
import {
  extractJwtKid,
  verifyGoogleIdTokenWithJwks,
  type GoogleJwksResponse,
} from './jwks';
import { getIsoWeekKey, sanitizeDisplayName } from './validation';

export {
  assertSameOrigin,
  clearSessionCookieHeaders,
  createSessionCookieHeader,
  getSessionCookieName,
  LEGACY_SESSION_COOKIE_NAME,
  readSessionClaims,
  resolveRequestOrigin,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  type SessionClaims,
};

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const JWKS_FORCE_REFRESH_COOLDOWN_MS = 60_000;

let lastJwksForceRefreshMs = 0;

interface GoogleVerifyConfig {
  clientId: string;
  sessionSecret: string;
  identityPepper: string;
}

function getGoogleVerifyConfig(env: Env): GoogleVerifyConfig | null {
  if (!env.GOOGLE_CLIENT_ID || !env.SESSION_SECRET || !env.IDENTITY_PEPPER) {
    return null;
  }
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    sessionSecret: env.SESSION_SECRET,
    identityPepper: env.IDENTITY_PEPPER,
  };
}

export function isGoogleAuthConfigured(env: Env): boolean {
  return getGoogleVerifyConfig(env) !== null;
}

async function fetchGoogleJwks(
  bypassCache = false,
): Promise<{ jwks: GoogleJwksResponse; fromCache: boolean } | null> {
  const cfCaches =
    typeof caches !== 'undefined'
      ? (caches as CacheStorage & { default?: Cache })
      : null;
  const cache = cfCaches?.default ?? null;
  const cacheKey = new Request(GOOGLE_JWKS_URL);

  if (cache && !bypassCache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      try {
        return {
          jwks: (await cached.json()) as GoogleJwksResponse,
          fromCache: true,
        };
      } catch {
        // Fall through to network fetch
      }
    }
  }

  const res = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;

  const text = await res.text();
  if (cache) {
    const toCache = new Response(text, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      },
    });
    await cache.put(cacheKey, toCache);
  }

  try {
    return {
      jwks: JSON.parse(text) as GoogleJwksResponse,
      fromCache: false,
    };
  } catch {
    return null;
  }
}

async function allocateUniqueTag(db: D1Database): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = generatePlayerTag();
    const existing = await db
      .prepare('SELECT 1 FROM players WHERE tag = ? LIMIT 1')
      .bind(candidate)
      .first();
    if (!existing) return candidate;
  }
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(10000 + (buf[0] % 90000));
}

export interface GoogleVerifyOutcome {
  ok: boolean;
  status?: 'welcome' | 'registered' | 'name-taken';
  playerId?: string;
  cookieHeader?: string;
  error?: string;
  httpStatus: number;
}

/**
 * Verifies a Google GIS ID token server-side, creates or loads the zero-PII player record,
 * and returns a signed HttpOnly session cookie.
 */
export async function verifyGoogleCredentialRequest(
  request: Request,
  env: Env,
  parsedBody?: { credential?: unknown; localName?: unknown },
): Promise<GoogleVerifyOutcome> {
  const cfg = getGoogleVerifyConfig(env);
  if (!cfg) {
    return {
      ok: false,
      error: 'Google Sign-In is not configured on this deployment.',
      httpStatus: 503,
    };
  }

  let body: { credential?: unknown; localName?: unknown };
  if (parsedBody) {
    body = parsedBody;
  } else {
    try {
      body = (await request.json()) as { credential?: unknown; localName?: unknown };
    } catch {
      return { ok: false, error: 'Invalid JSON body.', httpStatus: 400 };
    }
  }

  if (typeof body.credential !== 'string' || body.credential.length < 40) {
    return { ok: false, error: 'Missing Google ID token.', httpStatus: 400 };
  }

  const kid = extractJwtKid(body.credential);
  if (!kid) {
    return { ok: false, error: 'Invalid or expired Google ID token.', httpStatus: 401 };
  }

  // Try cached Google JWKS first; only bypass cache if `kid` is missing from cached keys
  // AND at least 60 seconds have elapsed since the last forced refresh (anti-amplification DoS guard).
  const initialFetch = await fetchGoogleJwks(false);
  let jwks = initialFetch?.jwks ?? null;
  const hasKidInInitial = Boolean(
    jwks?.keys?.some((k) => k.kid === kid && k.kty === 'RSA'),
  );

  if (!hasKidInInitial && initialFetch?.fromCache) {
    const now = Date.now();
    if (now - lastJwksForceRefreshMs >= JWKS_FORCE_REFRESH_COOLDOWN_MS) {
      lastJwksForceRefreshMs = now;
      const refreshed = await fetchGoogleJwks(true);
      if (refreshed) {
        jwks = refreshed.jwks;
      }
    }
  }

  const verified = jwks
    ? await verifyGoogleIdTokenWithJwks(body.credential, cfg.clientId, jwks)
    : null;

  if (!verified) {
    return { ok: false, error: 'Invalid or expired Google ID token.', httpStatus: 401 };
  }

  // One-way keyed HMAC hash: raw Google `sub` is discarded immediately and never persisted.
  const subjectHash = await hmacSha256Hex(cfg.identityPepper, `google:${verified.sub}`);
  const nowMs = Date.now();

  const existingIdentity = await env.DB.prepare(
    'SELECT player_id FROM auth_identities WHERE provider = ? AND subject_hash = ? LIMIT 1',
  )
    .bind('google', subjectHash)
    .first<{ player_id: string }>();

  let playerId: string;
  let sessionVersion = 1;
  let status: 'welcome' | 'registered' | 'name-taken';

  if (existingIdentity) {
    playerId = existingIdentity.player_id;
    await env.DB.prepare('UPDATE players SET last_active_at = ? WHERE id = ?')
      .bind(nowMs, playerId)
      .run();
    const versionRow = await env.DB.prepare(
      'SELECT session_version FROM players WHERE id = ? LIMIT 1',
    )
      .bind(playerId)
      .first<{ session_version: number }>();
    sessionVersion = versionRow?.session_version ?? 1;
    status = 'welcome';
  } else {
    playerId = crypto.randomUUID();
    const displayName = sanitizeDisplayName(body.localName);
    const displayNameLower = displayName.toLowerCase();

    const dupRow = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM players WHERE display_name_lower = ?',
    )
      .bind(displayNameLower)
      .first<{ count: number }>();
    const hasDuplicateName = (dupRow?.count ?? 0) > 0;

    const tag = await allocateUniqueTag(env.DB);
    const weekKey = getIsoWeekKey(nowMs);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO players (
          id, display_name, display_name_lower, tag,
          training_elo, training_rd, pvp_elo, pvp_rd,
          xp, weekly_xp, week_key,
          games_played, wins, draws, losses,
          pvp_games, pvp_wins, pvp_draws, pvp_losses,
          last_checkin_at, created_at, last_active_at
        ) VALUES (?, ?, ?, ?, 800, 240, 1000, 240, 50, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, ?)`,
      ).bind(playerId, displayName, displayNameLower, tag, weekKey, nowMs, nowMs),
      env.DB.prepare(
        'INSERT INTO auth_identities (provider, subject_hash, player_id, created_at) VALUES (?, ?, ?, ?)',
      ).bind('google', subjectHash, playerId, nowMs),
    ]);

    sessionVersion = 1;
    status = hasDuplicateName ? 'name-taken' : 'registered';
  }

  const cookieHeader = await createSessionCookieHeader(
    request,
    cfg.sessionSecret,
    playerId,
    sessionVersion,
  );
  console.log(
    JSON.stringify({
      message: 'google_id_token_verified',
      status,
      playerId,
    }),
  );

  return {
    ok: true,
    status,
    playerId,
    cookieHeader,
    httpStatus: 200,
  };
}
