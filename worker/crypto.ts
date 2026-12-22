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

export async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(input));
  return toBase64Url(new Uint8Array(digest));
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
    if (key) cookies[key] = decodeURIComponent(val);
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

export function decodeJwtPayloadUnsafe<T>(jwt: string): T | null {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(textDecoder.decode(fromBase64Url(parts[1]))) as T;
  } catch {
    return null;
  }
}
