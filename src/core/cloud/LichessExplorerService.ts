/**
 * Hybrid 2-Layer Opening Explorer & Pure Client-Side Lichess OAuth2 PKCE Client.
 *
 * Layer 1 (Offline, instant, zero account):
 *   Uses the CC0-derived offline Master Opening Book (`src/data/masterOpeningBook.ts`)
 *   indexed by normalized EPD + 64-bit Zobrist hash and caches lookups in IndexedDB
 *   `eloquest_db_v1` (`openingBooks` store). Zero network calls.
 *
 * Layer 2 (Opt-In Live):
 *   Pure client-side Lichess OAuth2 PKCE (S256 via Web Crypto `crypto.subtle.digest`,
 *   zero backend secret, self-host safe, zero PII). Token is stored solely in
 *   `localStorage` under `eloquest_lichess_pkce_v1` with 1-click disconnect.
 *   Live queries to `https://explorer.lichess.ovh/{masters|lichess}` run through a
 *   serialized 1-at-a-time queue with 60s HTTP 429 backoff, clean `authRequired: true`
 *   signaling on HTTP 401, and IndexedDB `apiCache` TTL caching.
 */

import {
  lookupMasterBookByFen,
  type MasterBookMoveStat,
} from '../../data/masterOpeningBook';
import {
  identifyOpeningFromFen,
  normalizeFenKey,
  zobristKeyHex,
} from '../chess/OpeningsBook';
import {
  idbGet,
  idbGetCached,
  idbPut,
  idbSetCached,
} from '../storage/IndexedDbStore';

export const LICHESS_PKCE_STORAGE_KEY = 'eloquest_lichess_pkce_v1';
export const LICHESS_PKCE_PENDING_KEY = 'eloquest_lichess_pkce_pending_v1';
export const DEFAULT_LICHESS_CLIENT_ID = 'eloquest.hasielhassan.com';

const LICHESS_OAUTH_AUTHORIZE_URL = 'https://lichess.org/oauth';
const LICHESS_OAUTH_TOKEN_URL = 'https://lichess.org/api/token';
const LICHESS_EXPLORER_BASE_URL = 'https://explorer.lichess.ovh';

const RATE_LIMIT_BACKOFF_MS = 60_000;
const TTL_LIVE_MASTERS_MS = 24 * 60 * 60 * 1000; // 24 hours
const TTL_LIVE_LICHESS_MS = 6 * 60 * 60 * 1000; // 6 hours
const PENDING_PKCE_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes

export type ExplorerDatabase = 'masters' | 'lichess';
export type ExplorerSource = 'offline' | 'lichess-masters' | 'lichess-db';

export interface ExplorerOpeningInfo {
  eco: string;
  name: string;
  nameEs?: string;
}

export interface ExplorerMoveStat {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  total: number;
  whitePct: number;
  drawPct: number;
  blackPct: number;
  averageRating?: number;
}

export interface OpeningExplorerResult {
  fen: string;
  fenKey: string;
  zobristHex: string;
  source: ExplorerSource;
  opening: ExplorerOpeningInfo | null;
  white: number;
  draws: number;
  black: number;
  total: number;
  moves: ExplorerMoveStat[];
  /** Set to true when Lichess returns HTTP 401 and user opt-in OAuth2 PKCE is needed. */
  authRequired?: boolean;
  /** Set to true when Lichess rate-limit (HTTP 429) backoff is active. */
  rateLimited?: boolean;
  retryAfterMs?: number;
  /** True when live enrichment fell back to the instant offline book. */
  offlineFallback?: boolean;
  error?: string;
}

export interface LichessAuthStatus {
  connected: boolean;
  connectedAt: number | null;
  expiresAt: number | null;
  clientId: string;
}

export interface BuildLichessPkceOptions {
  clientId?: string;
  scope?: string;
}

export interface CompleteLichessPkceOptions {
  clientId?: string;
  signal?: AbortSignal;
}

export interface LiveExplorerOptions {
  db: ExplorerDatabase;
  signal?: AbortSignal;
  /** Max candidate moves to request from Lichess (default 12). */
  moves?: number;
  /** Optional Lichess rating brackets (only used for `db: 'lichess'`). */
  ratings?: readonly number[];
  /** Optional Lichess speed filters (only used for `db: 'lichess'`). */
  speeds?: readonly string[];
}

export interface HybridExplorerOptions {
  /**
   * - `'offline'` (default): Layer 1 offline book only (zero network calls)
   * - `'hybrid'`: returns offline immediately via `onOfflineReady` and enriches with live Lichess when online
   * - `'live'`: queries live Lichess with graceful fallback to offline book on 401/429/network errors
   */
  mode?: 'offline' | 'hybrid' | 'live';
  /** Convenience shorthand equivalent to `mode: 'hybrid'`. */
  includeLive?: boolean;
  db?: ExplorerDatabase;
  signal?: AbortSignal;
  moves?: number;
  ratings?: readonly number[];
  speeds?: readonly string[];
  /** Invoked synchronously/immediately once Layer 1 offline data resolves, before any network wait. */
  onOfflineReady?: (offlineResult: OpeningExplorerResult) => void;
}

interface StoredLichessToken {
  accessToken: string;
  tokenType: string;
  scope?: string;
  connectedAt: number;
  expiresAt: number | null;
  clientId: string;
}

interface PendingPkceSession {
  codeVerifier: string;
  state: string;
  redirectUri: string;
  clientId: string;
  createdAt: number;
}

// In-memory storage fallbacks when Web Storage is unavailable (Node/Vitest/restricted contexts)
const memoryLocalStorage = new Map<string, string>();
const memorySessionStorage = new Map<string, string>();

let explorerRateLimitedUntilMs = 0;
let explorerQueueTail: Promise<void> = Promise.resolve();

function getStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof globalThis === 'undefined') return null;
    const target = kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
    if (
      target &&
      typeof target.getItem === 'function' &&
      typeof target.setItem === 'function' &&
      typeof target.removeItem === 'function'
    ) {
      return target;
    }
    return null;
  } catch {
    return null;
  }
}

function readStorageItem(kind: 'local' | 'session', key: string): string | null {
  const storage = getStorage(kind);
  if (storage) {
    try {
      return storage.getItem(key);
    } catch {
      // Fall through to memory fallback
    }
  }
  const map = kind === 'local' ? memoryLocalStorage : memorySessionStorage;
  return map.get(key) ?? null;
}

function writeStorageItem(kind: 'local' | 'session', key: string, value: string): void {
  const storage = getStorage(kind);
  if (storage) {
    try {
      storage.setItem(key, value);
      return;
    } catch {
      // Fall through to memory fallback
    }
  }
  const map = kind === 'local' ? memoryLocalStorage : memorySessionStorage;
  map.set(key, value);
}

function removeStorageItem(kind: 'local' | 'session', key: string): void {
  const storage = getStorage(kind);
  if (storage) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage error
    }
  }
  const map = kind === 'local' ? memoryLocalStorage : memorySessionStorage;
  map.delete(key);
}

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * Pure RFC 4648 Section 5 Base64URL encoder (zero padding, environment-agnostic).
 */
function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63] +
      BASE64URL_ALPHABET[n & 63];
  }
  const remaining = bytes.length - i;
  if (remaining === 1) {
    const n = bytes[i] << 16;
    out += BASE64URL_ALPHABET[(n >>> 18) & 63] + BASE64URL_ALPHABET[(n >>> 12) & 63];
  } else if (remaining === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63];
  }
  return out;
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToBase64Url(bytes);
}

async function computePkceS256Challenge(verifier: string): Promise<string> {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is required for Lichess OAuth2 PKCE.');
  }
  const encoded = new TextEncoder().encode(verifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

function readStoredToken(): StoredLichessToken | null {
  const raw = readStorageItem('local', LICHESS_PKCE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredLichessToken>;
    if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken.trim()) {
      return null;
    }
    if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt) {
      removeStorageItem('local', LICHESS_PKCE_STORAGE_KEY);
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      tokenType: typeof parsed.tokenType === 'string' && parsed.tokenType ? parsed.tokenType : 'Bearer',
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
      connectedAt: typeof parsed.connectedAt === 'number' ? parsed.connectedAt : Date.now(),
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null,
      clientId:
        typeof parsed.clientId === 'string' && parsed.clientId
          ? parsed.clientId
          : DEFAULT_LICHESS_CLIENT_ID,
    };
  } catch {
    return null;
  }
}

// ==================== LICHESS OAUTH2 PKCE PUBLIC API ====================

/**
 * Returns true if a valid, non-expired Lichess PKCE access token is stored locally.
 */
export function isLichessConnected(): boolean {
  return readStoredToken() !== null;
}

/**
 * Returns non-PII connection metadata for the local Lichess OAuth2 PKCE session.
 */
export function getLichessAuthStatus(): LichessAuthStatus {
  const token = readStoredToken();
  if (!token) {
    return {
      connected: false,
      connectedAt: null,
      expiresAt: null,
      clientId: DEFAULT_LICHESS_CLIENT_ID,
    };
  }
  return {
    connected: true,
    connectedAt: token.connectedAt,
    expiresAt: token.expiresAt,
    clientId: token.clientId,
  };
}

/**
 * Generates a PKCE S256 verifier + anti-CSRF state, persists them in `sessionStorage`,
 * and returns the Lichess OAuth2 authorization URL to redirect the user to.
 */
export async function buildLichessPkceAuthorizeUrl(
  redirectUri: string,
  options?: BuildLichessPkceOptions,
): Promise<{ url: string; state: string }> {
  const trimmedRedirect = redirectUri.trim();
  if (!trimmedRedirect) {
    throw new Error('redirectUri is required for Lichess OAuth2 PKCE.');
  }

  const clientId = options?.clientId?.trim() || DEFAULT_LICHESS_CLIENT_ID;
  const codeVerifier = randomBase64Url(48); // 64 URL-safe chars (RFC 7636: 43..128)
  const codeChallenge = await computePkceS256Challenge(codeVerifier);
  const state = randomBase64Url(24);

  const pending: PendingPkceSession = {
    codeVerifier,
    state,
    redirectUri: trimmedRedirect,
    clientId,
    createdAt: Date.now(),
  };
  writeStorageItem('session', LICHESS_PKCE_PENDING_KEY, JSON.stringify(pending));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: trimmedRedirect,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    state,
  });

  const scope = options?.scope?.trim();
  if (scope) {
    params.set('scope', scope);
  }

  return {
    url: `${LICHESS_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
    state,
  };
}

/**
 * Completes the pure client-side Lichess OAuth2 PKCE callback by validating `state`,
 * exchanging `code` + `code_verifier` at `https://lichess.org/api/token`, and storing
 * only the OAuth token (zero PII) in `localStorage` under `eloquest_lichess_pkce_v1`.
 */
export async function completeLichessPkceCallback(
  code: string,
  state: string,
  redirectUri: string,
  options?: CompleteLichessPkceOptions,
): Promise<LichessAuthStatus> {
  const cleanCode = code.trim();
  const cleanState = state.trim();
  if (!cleanCode || !cleanState) {
    throw new Error('Missing OAuth authorization code or state.');
  }

  const rawPending = readStorageItem('session', LICHESS_PKCE_PENDING_KEY);
  // Consume pending session immediately (one-time use)
  removeStorageItem('session', LICHESS_PKCE_PENDING_KEY);

  if (!rawPending) {
    throw new Error('No pending Lichess OAuth2 PKCE session found.');
  }

  let pending: PendingPkceSession;
  try {
    pending = JSON.parse(rawPending) as PendingPkceSession;
  } catch {
    throw new Error('Invalid Lichess OAuth2 PKCE session payload.');
  }

  if (
    !pending.codeVerifier ||
    !pending.state ||
    pending.state !== cleanState ||
    Date.now() - pending.createdAt > PENDING_PKCE_MAX_AGE_MS
  ) {
    throw new Error('Lichess OAuth2 state verification failed or expired.');
  }

  const resolvedRedirect = redirectUri.trim() || pending.redirectUri;
  const clientId = options?.clientId?.trim() || pending.clientId || DEFAULT_LICHESS_CLIENT_ID;

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: cleanCode,
    code_verifier: pending.codeVerifier,
    redirect_uri: resolvedRedirect,
    client_id: clientId,
  });

  const response = await fetch(LICHESS_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    credentials: 'omit',
    body: body.toString(),
    signal: options?.signal,
  });

  if (!response.ok) {
    throw new Error(`Lichess token exchange failed with HTTP ${response.status}.`);
  }

  const json = (await response.json()) as {
    access_token?: string;
    token_type?: string;
    expires_in?: number;
    scope?: string;
  };

  if (!json.access_token || typeof json.access_token !== 'string') {
    throw new Error('Lichess token response did not include an access_token.');
  }

  const now = Date.now();
  const expiresAt =
    typeof json.expires_in === 'number' && Number.isFinite(json.expires_in) && json.expires_in > 0
      ? now + json.expires_in * 1000
      : null;

  const record: StoredLichessToken = {
    accessToken: json.access_token,
    tokenType: typeof json.token_type === 'string' && json.token_type ? json.token_type : 'Bearer',
    scope: typeof json.scope === 'string' ? json.scope : undefined,
    connectedAt: now,
    expiresAt,
    clientId,
  };

  writeStorageItem('local', LICHESS_PKCE_STORAGE_KEY, JSON.stringify(record));

  return {
    connected: true,
    connectedAt: record.connectedAt,
    expiresAt: record.expiresAt,
    clientId: record.clientId,
  };
}

/**
 * 1-click disconnect: immediately purges the local Lichess PKCE token and pending session,
 * then sends a best-effort non-blocking revocation request to Lichess when online.
 */
export async function disconnectLichessAccount(): Promise<void> {
  const existing = readStoredToken();
  removeStorageItem('local', LICHESS_PKCE_STORAGE_KEY);
  removeStorageItem('session', LICHESS_PKCE_PENDING_KEY);

  if (!existing?.accessToken) return;

  try {
    await fetch(LICHESS_OAUTH_TOKEN_URL, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${existing.accessToken}`,
      },
      credentials: 'omit',
    });
  } catch {
    // Offline or network rejection is fine — local credentials are already purged.
  }
}

// ==================== SHARED FORMATTING & QUEUE HELPERS ====================

function roundPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function toExplorerMoveStat(raw: {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}): ExplorerMoveStat {
  const white = Math.max(0, Number(raw.white) || 0);
  const draws = Math.max(0, Number(raw.draws) || 0);
  const black = Math.max(0, Number(raw.black) || 0);
  const total = white + draws + black;
  return {
    uci: raw.uci,
    san: raw.san,
    white,
    draws,
    black,
    total,
    whitePct: roundPct(white, total),
    drawPct: roundPct(draws, total),
    blackPct: roundPct(black, total),
    averageRating:
      typeof raw.averageRating === 'number' && Number.isFinite(raw.averageRating)
        ? Math.round(raw.averageRating)
        : undefined,
  };
}

export function getExplorerRateLimitRemainingMs(): number {
  return Math.max(0, explorerRateLimitedUntilMs - Date.now());
}

/**
 * Resets explorer rate-limit backoff and in-memory storage fallbacks. Intended for unit tests.
 */
export function resetLichessExplorerStateForTests(): void {
  explorerRateLimitedUntilMs = 0;
  memoryLocalStorage.clear();
  memorySessionStorage.clear();
}

function enqueueExplorerRequest<T>(task: () => Promise<T>): Promise<T> {
  const result = explorerQueueTail.then(() => task());
  explorerQueueTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function resolveLocalOpening(fen: string): ExplorerOpeningInfo | null {
  const match = identifyOpeningFromFen(fen);
  if (!match) return null;
  return {
    eco: match.eco,
    name: match.name,
    nameEs: match.nameEs,
  };
}

// ==================== LAYER 1: OFFLINE OPENING EXPLORER ====================

/**
 * Layer 1 (Offline, instant, zero account, zero network):
 * Looks up the position by normalized EPD / 64-bit Zobrist hash in the compact
 * CC0-derived Master Opening Book and caches computed results in IndexedDB
 * `eloquest_db_v1` (`openingBooks` store).
 */
export async function queryOfflineOpeningExplorer(fen: string): Promise<OpeningExplorerResult> {
  const fenKey = normalizeFenKey(fen);
  const zobristHex = zobristKeyHex(fen);
  const cacheKey = `offline:v1:${zobristHex}`;

  const cached = await idbGet<OpeningExplorerResult>('openingBooks', cacheKey);
  if (cached && cached.fenKey === fenKey && cached.source === 'offline') {
    return {
      ...cached,
      fen,
    };
  }

  const bookEntry = lookupMasterBookByFen(fen);
  const opening = bookEntry?.opening ?? resolveLocalOpening(fen);

  const moves: ExplorerMoveStat[] = (bookEntry?.moves ?? []).map((m: MasterBookMoveStat) =>
    toExplorerMoveStat(m),
  );
  const white = bookEntry?.white ?? 0;
  const draws = bookEntry?.draws ?? 0;
  const black = bookEntry?.black ?? 0;
  const total = white + draws + black;

  const result: OpeningExplorerResult = {
    fen,
    fenKey,
    zobristHex,
    source: 'offline',
    opening,
    white,
    draws,
    black,
    total,
    moves,
  };

  await idbPut('openingBooks', cacheKey, result);
  return result;
}

// ==================== LAYER 2: LIVE LICHESS OPENING EXPLORER ====================

interface RawLichessExplorerPayload {
  white?: number;
  draws?: number;
  black?: number;
  opening?: { eco?: string; name?: string } | null;
  moves?: Array<{
    uci?: string;
    san?: string;
    white?: number;
    draws?: number;
    black?: number;
    averageRating?: number;
  }>;
}

/**
 * Layer 2 (Opt-In Live):
 * Queries `https://explorer.lichess.ovh/{db}?fen=...` through a serialized queue with
 * optional PKCE `Authorization: Bearer <token>`, 60s HTTP 429 backoff, clean
 * `authRequired: true` indicator on HTTP 401, and IndexedDB `apiCache` caching.
 */
export async function queryLiveLichessExplorer(
  fen: string,
  opts: LiveExplorerOptions,
): Promise<OpeningExplorerResult> {
  const db: ExplorerDatabase = opts.db === 'lichess' ? 'lichess' : 'masters';
  const source: ExplorerSource = db === 'masters' ? 'lichess-masters' : 'lichess-db';
  const fenKey = normalizeFenKey(fen);
  const zobristHex = zobristKeyHex(fen);
  const localOpening = resolveLocalOpening(fen);

  const movesLimit = Math.max(1, Math.min(20, Math.round(opts.moves ?? 12)));
  const ratingsParam =
    db === 'lichess' && opts.ratings && opts.ratings.length > 0
      ? opts.ratings.join(',')
      : '';
  const speedsParam =
    db === 'lichess' && opts.speeds && opts.speeds.length > 0
      ? opts.speeds.join(',')
      : '';

  const cacheKey = `explorer:v1:${db}:${zobristHex}:m${movesLimit}:r${ratingsParam}:s${speedsParam}`;
  const ttlMs = db === 'masters' ? TTL_LIVE_MASTERS_MS : TTL_LIVE_LICHESS_MS;

  const cached = await idbGetCached<OpeningExplorerResult>(cacheKey, ttlMs);
  if (cached && !cached.authRequired && !cached.rateLimited && !cached.error) {
    return {
      ...cached,
      fen,
    };
  }

  return enqueueExplorerRequest(async () => {
    const remaining = getExplorerRateLimitRemainingMs();
    if (remaining > 0) {
      return {
        fen,
        fenKey,
        zobristHex,
        source,
        opening: localOpening,
        white: 0,
        draws: 0,
        black: 0,
        total: 0,
        moves: [],
        rateLimited: true,
        retryAfterMs: remaining,
        error: `Lichess Explorer rate limit active. Retry in ${Math.max(1, Math.ceil(remaining / 1000))}s.`,
      };
    }

    const params = new URLSearchParams({
      fen,
      moves: String(movesLimit),
      topGames: '0',
      recentGames: '0',
    });
    if (ratingsParam) params.set('ratings', ratingsParam);
    if (speedsParam) params.set('speeds', speedsParam);

    const url = `${LICHESS_EXPLORER_BASE_URL}/${db}?${params.toString()}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const token = readStoredToken();
    if (token?.accessToken) {
      headers.Authorization = `Bearer ${token.accessToken}`;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
        credentials: 'omit',
        signal: opts.signal,
      });
    } catch (err) {
      return {
        fen,
        fenKey,
        zobristHex,
        source,
        opening: localOpening,
        white: 0,
        draws: 0,
        black: 0,
        total: 0,
        moves: [],
        error: err instanceof Error ? err.message : 'Network error querying Lichess Explorer',
      };
    }

    if (response.status === 401) {
      return {
        fen,
        fenKey,
        zobristHex,
        source,
        opening: localOpening,
        white: 0,
        draws: 0,
        black: 0,
        total: 0,
        moves: [],
        authRequired: true,
      };
    }

    if (response.status === 429) {
      const retryAfterHeader = response.headers.get('Retry-After');
      const parsedSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : Number.NaN;
      const waitMs =
        Number.isFinite(parsedSec) && parsedSec > 0
          ? Math.max(RATE_LIMIT_BACKOFF_MS, parsedSec * 1000)
          : RATE_LIMIT_BACKOFF_MS;
      explorerRateLimitedUntilMs = Date.now() + waitMs;
      return {
        fen,
        fenKey,
        zobristHex,
        source,
        opening: localOpening,
        white: 0,
        draws: 0,
        black: 0,
        total: 0,
        moves: [],
        rateLimited: true,
        retryAfterMs: waitMs,
        error: `Lichess Explorer rate limit active. Retry in ${Math.max(1, Math.ceil(waitMs / 1000))}s.`,
      };
    }

    if (!response.ok) {
      return {
        fen,
        fenKey,
        zobristHex,
        source,
        opening: localOpening,
        white: 0,
        draws: 0,
        black: 0,
        total: 0,
        moves: [],
        error: `Lichess Explorer returned HTTP ${response.status}.`,
      };
    }

    const payload = (await response.json()) as RawLichessExplorerPayload;
    const white = Math.max(0, Number(payload.white) || 0);
    const draws = Math.max(0, Number(payload.draws) || 0);
    const black = Math.max(0, Number(payload.black) || 0);
    const total = white + draws + black;

    const moves: ExplorerMoveStat[] = Array.isArray(payload.moves)
      ? payload.moves
          .filter(
            (m): m is Required<Pick<typeof m, 'uci' | 'san'>> & typeof m =>
              typeof m?.uci === 'string' && typeof m?.san === 'string',
          )
          .map((m) =>
            toExplorerMoveStat({
              uci: m.uci,
              san: m.san,
              white: Number(m.white) || 0,
              draws: Number(m.draws) || 0,
              black: Number(m.black) || 0,
              averageRating: m.averageRating,
            }),
          )
      : [];

    const remoteOpening: ExplorerOpeningInfo | null =
      payload.opening && payload.opening.eco && payload.opening.name
        ? {
            eco: payload.opening.eco,
            name: payload.opening.name,
            nameEs: localOpening?.nameEs,
          }
        : localOpening;

    const result: OpeningExplorerResult = {
      fen,
      fenKey,
      zobristHex,
      source,
      opening: remoteOpening,
      white,
      draws,
      black,
      total,
      moves,
    };

    await idbSetCached(cacheKey, result);
    return result;
  });
}

// ==================== UNIFIED HYBRID OPENING EXPLORER ====================

/**
 * Unified 2-layer Opening Explorer query:
 * - Always resolves Layer 1 offline book immediately (invoking `opts.onOfflineReady` if passed).
 * - When live enrichment is explicitly requested (`mode: 'hybrid' | 'live'` or `includeLive: true`),
 *   queries Layer 2 Lichess Explorer and gracefully falls back to the offline book on 401/429/offline
 *   while preserving `authRequired` / `rateLimited` indicators for the UI.
 */
export async function queryHybridOpeningExplorer(
  fen: string,
  opts?: HybridExplorerOptions,
): Promise<OpeningExplorerResult> {
  const offline = await queryOfflineOpeningExplorer(fen);
  opts?.onOfflineReady?.(offline);

  const wantsLive =
    opts?.includeLive === true || opts?.mode === 'hybrid' || opts?.mode === 'live';

  if (!wantsLive) {
    return offline;
  }

  const live = await queryLiveLichessExplorer(fen, {
    db: opts?.db ?? 'masters',
    signal: opts?.signal,
    moves: opts?.moves,
    ratings: opts?.ratings,
    speeds: opts?.speeds,
  });

  if (live.authRequired) {
    return {
      ...offline,
      authRequired: true,
      offlineFallback: true,
    };
  }

  if (live.rateLimited || live.error) {
    return {
      ...offline,
      rateLimited: live.rateLimited,
      retryAfterMs: live.retryAfterMs,
      error: live.error,
      offlineFallback: true,
    };
  }

  return live;
}
