/**
 * Optional Google OAuth 2.0 + PKCE (OIDC minimal `openid` scope only).
 * Never stores emails, real names, or profile photos — only HMAC-SHA256(pepper, 'google:' + sub).
 */

import {
  buildCookieHeader,
  decodeJwtPayloadUnsafe,
  generatePlayerTag,
  generateRandomBase64Url,
  hmacSha256Hex,
  parseCookies,
  sha256Base64Url,
  signToken,
  timingSafeEqualStrings,
  verifyToken,
} from './crypto';
import { getIsoWeekKey, sanitizeDisplayName } from './validation';

export const SESSION_COOKIE_NAME = 'eq_session';
export const OAUTH_STATE_COOKIE_NAME = 'eq_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const OAUTH_STATE_TTL_SECONDS = 60 * 10; // 10 minutes

export interface SessionClaims {
  pid: string; // Internal opaque player UUID
}

interface OAuthStatePayload {
  state: string;
  verifier: string;
  nonce: string;
  localName: string;
  returnTo: string;
}

interface GoogleTokenResponse {
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleIdTokenClaims {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  nonce?: string;
}

interface GoogleAuthSecrets {
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
  identityPepper: string;
}

function getGoogleSecrets(env: Env): GoogleAuthSecrets | null {
  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.SESSION_SECRET ||
    !env.IDENTITY_PEPPER
  ) {
    return null;
  }
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    sessionSecret: env.SESSION_SECRET,
    identityPepper: env.IDENTITY_PEPPER,
  };
}

export function isGoogleAuthConfigured(env: Env): boolean {
  return getGoogleSecrets(env) !== null;
}

export function resolveRequestOrigin(request: Request, env: Env): string {
  const reqUrl = new URL(request.url);
  if (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') {
    return reqUrl.origin;
  }
  return env.APP_ORIGIN || reqUrl.origin;
}

export async function readSessionPlayerId(request: Request, env: Env): Promise<string | null> {
  if (!env.SESSION_SECRET) return null;
  const cookies = parseCookies(request.headers.get('Cookie'));
  const raw = cookies[SESSION_COOKIE_NAME];
  if (!raw) return null;
  const claims = await verifyToken<SessionClaims>(env.SESSION_SECRET, raw);
  return claims?.pid ?? null;
}

export function clearSessionCookieHeader(request: Request): string {
  const isSecure = new URL(request.url).protocol === 'https:';
  return buildCookieHeader(SESSION_COOKIE_NAME, '', {
    maxAgeSeconds: 0,
    secure: isSecure,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

export async function createSessionCookieHeader(
  request: Request,
  sessionSecret: string,
  playerId: string,
): Promise<string> {
  const isSecure = new URL(request.url).protocol === 'https:';
  const token = await signToken<SessionClaims>(
    sessionSecret,
    { pid: playerId },
    SESSION_TTL_SECONDS,
  );
  return buildCookieHeader(SESSION_COOKIE_NAME, token, {
    maxAgeSeconds: SESSION_TTL_SECONDS,
    secure: isSecure,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

export async function startGoogleOAuth(request: Request, env: Env): Promise<Response> {
  const secrets = getGoogleSecrets(env);
  if (!secrets) {
    return Response.json(
      { error: 'Google Sign-In is not configured on this deployment.' },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const localName = sanitizeDisplayName(url.searchParams.get('localName'));
  const returnTo = url.searchParams.get('returnTo') === 'arena' ? 'arena' : 'profile';
  const origin = resolveRequestOrigin(request, env);
  const redirectUri = `${origin}/api/auth/google/callback`;

  const state = generateRandomBase64Url(24);
  const verifier = generateRandomBase64Url(32);
  const nonce = generateRandomBase64Url(16);
  const challenge = await sha256Base64Url(verifier);

  const signedStateCookie = await signToken<OAuthStatePayload>(
    secrets.sessionSecret,
    { state, verifier, nonce, localName, returnTo },
    OAUTH_STATE_TTL_SECONDS,
  );

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', secrets.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  // Strict zero-PII scope: request ONLY `openid` (never email or profile!)
  authUrl.searchParams.set('scope', 'openid');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  const isSecure = url.protocol === 'https:';
  const headers = new Headers();
  headers.set('Location', authUrl.toString());
  headers.set(
    'Set-Cookie',
    buildCookieHeader(OAUTH_STATE_COOKIE_NAME, signedStateCookie, {
      maxAgeSeconds: OAUTH_STATE_TTL_SECONDS,
      secure: isSecure,
      httpOnly: true,
      sameSite: 'Lax',
    }),
  );
  headers.set('Cache-Control', 'no-store');

  return new Response(null, { status: 302, headers });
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
  // High-entropy fallback if 4-digit space is ever heavily populated
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(10000 + (buf[0] % 90000));
}

export async function handleGoogleOAuthCallback(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const origin = resolveRequestOrigin(request, env);
  const isSecure = url.protocol === 'https:';

  const clearStateCookie = buildCookieHeader(OAUTH_STATE_COOKIE_NAME, '', {
    maxAgeSeconds: 0,
    secure: isSecure,
    httpOnly: true,
    sameSite: 'Lax',
  });

  const redirectWithError = (reason: string): Response => {
    const headers = new Headers();
    headers.set('Location', `${origin}/#/profile?cloudError=${encodeURIComponent(reason)}`);
    headers.append('Set-Cookie', clearStateCookie);
    headers.set('Cache-Control', 'no-store');
    return new Response(null, { status: 302, headers });
  };

  const secrets = getGoogleSecrets(env);
  if (!secrets) {
    return redirectWithError('not_configured');
  }

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    return redirectWithError(oauthError === 'access_denied' ? 'cancelled' : 'provider_error');
  }

  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawStateCookie = cookies[OAUTH_STATE_COOKIE_NAME];

  if (!code || !returnedState || !rawStateCookie) {
    return redirectWithError('invalid_state');
  }

  const saved = await verifyToken<OAuthStatePayload>(secrets.sessionSecret, rawStateCookie);
  if (!saved || !(await timingSafeEqualStrings(returnedState, saved.state))) {
    return redirectWithError('invalid_state');
  }

  const redirectUri = `${origin}/api/auth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: secrets.clientId,
      client_secret: secrets.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });

  if (!tokenRes.ok) {
    console.error(JSON.stringify({ message: 'google_token_exchange_failed', status: tokenRes.status }));
    return redirectWithError('token_exchange_failed');
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.id_token) {
    return redirectWithError('missing_id_token');
  }

  // Per OIDC Core §3.1.3.7, an ID token received directly from Google's TLS token endpoint
  // is validated by checking iss, aud, exp, nonce, and sub.
  const claims = decodeJwtPayloadUnsafe<GoogleIdTokenClaims>(tokenData.id_token);
  const nowSec = Math.floor(Date.now() / 1000);
  const validIssuer =
    claims?.iss === 'https://accounts.google.com' || claims?.iss === 'accounts.google.com';

  if (
    !claims ||
    !validIssuer ||
    claims.aud !== secrets.clientId ||
    typeof claims.sub !== 'string' ||
    claims.sub.length < 4 ||
    typeof claims.exp !== 'number' ||
    claims.exp < nowSec - 60 ||
    typeof claims.nonce !== 'string' ||
    !(await timingSafeEqualStrings(claims.nonce, saved.nonce))
  ) {
    return redirectWithError('invalid_id_token');
  }

  // One-way keyed HMAC hash: raw Google `sub` is discarded immediately and never persisted.
  const subjectHash = await hmacSha256Hex(secrets.identityPepper, `google:${claims.sub}`);
  const nowMs = Date.now();

  const existingIdentity = await env.DB.prepare(
    'SELECT player_id FROM auth_identities WHERE provider = ? AND subject_hash = ? LIMIT 1',
  )
    .bind('google', subjectHash)
    .first<{ player_id: string }>();

  let playerId: string;
  let cloudFlag: 'welcome' | 'registered' | 'name-taken';

  if (existingIdentity) {
    playerId = existingIdentity.player_id;
    await env.DB.prepare('UPDATE players SET last_active_at = ? WHERE id = ?')
      .bind(nowMs, playerId)
      .run();
    cloudFlag = 'welcome';
  } else {
    playerId = crypto.randomUUID();
    const displayName = sanitizeDisplayName(saved.localName);
    const displayNameLower = displayName.toLowerCase();

    // Check if another registered cloud player already uses this display name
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

    cloudFlag = hasDuplicateName ? 'name-taken' : 'registered';
  }

  const sessionCookie = await createSessionCookieHeader(request, secrets.sessionSecret, playerId);
  const targetRoute = saved.returnTo === 'arena' && cloudFlag !== 'name-taken' ? 'arena' : 'profile';
  const headers = new Headers();
  headers.set('Location', `${origin}/#/${targetRoute}?cloud=${cloudFlag}`);
  headers.append('Set-Cookie', clearStateCookie);
  headers.append('Set-Cookie', sessionCookie);
  headers.set('Cache-Control', 'no-store');

  console.log(
    JSON.stringify({
      message: 'google_oauth_success',
      status: cloudFlag,
      playerId,
    }),
  );

  return new Response(null, { status: 302, headers });
}
