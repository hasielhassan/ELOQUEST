/**
 * Web Crypto helpers for ELOQUEST Cloudflare Worker.
 * Uses only Web Crypto API (crypto.subtle, crypto.getRandomValues, crypto.randomUUID).
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  return toHex(await hmacSha256Bytes(secret, message));
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests so lengths never leak via timing.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(a)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(b)),
  ]);
  const viewA = new Uint8Array(ha);
  const viewB = new Uint8Array(hb);
  const subtle: Pick<SubtleCrypto, 'digest'> & {
    timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
  } = crypto.subtle;
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(viewA, viewB);
  }
  // Constant-time XOR fallback for standard Web/Node test runtimes
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

export function generateRandomBase64Url(byteLength = 32): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return toBase64Url(buf);
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generates an unambiguous 6-character uppercase room code using CSPRNG. */
export function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return out;
}

/** Generates a 4-digit numeric discriminator badge (1000–9999) using CSPRNG. */
export function generatePlayerTag(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const n = 1000 + (buf[0] % 9000);
  return String(n);
}

export interface SignedEnvelope<T> {
  data: T;
  exp: number;
}

export async function signToken<T>(
  secret: string,
  data: T,
  ttlSeconds: number,
  nowMs = Date.now(),
): Promise<string> {
  const envelope: SignedEnvelope<T> = {
    data,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const payload = toBase64Url(textEncoder.encode(JSON.stringify(envelope)));
  const sig = toBase64Url(await hmacSha256Bytes(secret, payload));
  return `${payload}.${sig}`;
}

export async function verifyToken<T>(
  secret: string,
  token: string,
  nowMs = Date.now(),
): Promise<T | null> {
  if (!secret || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = toBase64Url(await hmacSha256Bytes(secret, payload));
  const ok = await timingSafeEqualStrings(sig, expectedSig);
  if (!ok) return null;

  try {
    const envelope = JSON.parse(textDecoder.decode(fromBase64Url(payload))) as SignedEnvelope<T>;
    if (typeof envelope.exp !== 'number' || envelope.exp < Math.floor(nowMs / 1000)) {
      return null;
    }
    return envelope.data;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function buildCookieHeader(
  name: string,
  value: string,
  options: {
    maxAgeSeconds?: number;
    secure?: boolean;
    httpOnly?: boolean;
    sameSite?: 'Lax' | 'Strict' | 'None';
    path?: string;
  } = {},
): string {
  const segments = [`${name}=${encodeURIComponent(value)}`];
  segments.push(`Path=${options.path ?? '/'}`);
  if (typeof options.maxAgeSeconds === 'number') {
    segments.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
  }
  if (options.httpOnly !== false) {
    segments.push('HttpOnly');
  }
  segments.push(`SameSite=${options.sameSite ?? 'Lax'}`);
  if (options.secure) {
    segments.push('Secure');
  }
  return segments.join('; ');
}

export const SESSION_COOKIE_NAME = '__Host-eq_session';
export const LEGACY_SESSION_COOKIE_NAME = 'eq_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

export interface SessionClaims {
  pid: string; // Internal opaque player UUID
  sv?: number; // Server-side session revocation version
}

export function resolveRequestOrigin(
  request: Request,
  env: { APP_ORIGIN?: string },
): string {
  const reqUrl = new URL(request.url);
  if (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') {
    return reqUrl.origin;
  }
  return env.APP_ORIGIN || reqUrl.origin;
}

/**
 * Enforces same-origin protection for mutating HTTP endpoints and WebSocket upgrades (CSRF / CSWSH defense).
 * Requires a valid matching `Origin` header and rejects `Sec-Fetch-Site: cross-site`.
 */
export function assertSameOrigin(
  request: Request,
  env: { APP_ORIGIN?: string },
): boolean {
  const secFetchSite = request.headers.get('Sec-Fetch-Site')?.trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const originHeader = request.headers.get('Origin')?.trim();
  if (!originHeader) {
    return false;
  }

  const expectedOrigin = resolveRequestOrigin(request, env);
  if (originHeader === expectedOrigin) {
    return true;
  }

  let reqUrl: URL;
  let originUrl: URL;
  try {
    reqUrl = new URL(request.url);
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  const isLocalTarget =
    reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1';
  if (isLocalTarget && originUrl.protocol === 'http:') {
    if (
      originHeader === 'http://localhost:5173' ||
      originHeader === 'http://localhost:8787' ||
      originUrl.hostname === '127.0.0.1'
    ) {
      return true;
    }
  }

  return false;
}

function isLocalHttpDevRequest(request: Request): boolean {
  const reqUrl = new URL(request.url);
  return (
    reqUrl.protocol === 'http:' &&
    (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1')
  );
}

export function getSessionCookieName(request: Request): string {
  const isSecure = new URL(request.url).protocol === 'https:';
  return isSecure && !isLocalHttpDevRequest(request)
    ? SESSION_COOKIE_NAME
    : LEGACY_SESSION_COOKIE_NAME;
}

export async function readSessionClaims(
  request: Request,
  env: { SESSION_SECRET?: string },
): Promise<SessionClaims | null> {
  if (!env.SESSION_SECRET) return null;
  const cookies = parseCookies(request.headers.get('Cookie'));
  const hostRaw = cookies[SESSION_COOKIE_NAME];
  if (hostRaw) {
    const claims = await verifyToken<SessionClaims>(env.SESSION_SECRET, hostRaw);
    if (claims?.pid) return claims;
  }
  const legacyRaw = cookies[LEGACY_SESSION_COOKIE_NAME];
  if (legacyRaw) {
    const claims = await verifyToken<SessionClaims>(env.SESSION_SECRET, legacyRaw);
    if (claims?.pid) return claims;
  }
  return null;
}

export function clearSessionCookieHeaders(request: Request): string[] {
  const isSecure = new URL(request.url).protocol === 'https:';
  const headers: string[] = [];
  if (isSecure) {
    headers.push(
      buildCookieHeader(SESSION_COOKIE_NAME, '', {
        maxAgeSeconds: 0,
        secure: true,
        httpOnly: true,
        sameSite: 'Strict',
      }),
    );
  }
  headers.push(
    buildCookieHeader(LEGACY_SESSION_COOKIE_NAME, '', {
      maxAgeSeconds: 0,
      secure: isSecure,
      httpOnly: true,
      sameSite: 'Strict',
    }),
  );
  return headers;
}

export async function createSessionCookieHeader(
  request: Request,
  sessionSecret: string,
  playerId: string,
  sessionVersion = 1,
): Promise<string> {
  const isSecure = new URL(request.url).protocol === 'https:';
  const cookieName = getSessionCookieName(request);
  const token = await signToken<SessionClaims>(
    sessionSecret,
    { pid: playerId, sv: sessionVersion },
    SESSION_TTL_SECONDS,
  );
  return buildCookieHeader(cookieName, token, {
    maxAgeSeconds: SESSION_TTL_SECONDS,
    secure: isSecure,
    httpOnly: true,
    sameSite: 'Strict',
  });
}
