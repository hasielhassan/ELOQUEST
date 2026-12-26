/**
 * Pure Web Crypto RS256 JWKS verifier for Google Identity Services ID tokens.
 * Zero Cloudflare-specific dependencies so it runs identically in Workers and Vitest unit tests.
 */

import { fromBase64Url } from './crypto';

export interface GoogleJwk extends JsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
  kty: string;
  n?: string;
  e?: string;
}

export interface GoogleJwksResponse {
  keys: GoogleJwk[];
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface RawGoogleIdClaims {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  nbf?: number;
}

export interface VerifiedGoogleClaims {
  sub: string;
  aud: string;
  iss: string;
  exp: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Extracts the unverified JWT header `kid` (key ID) from a compact RS256 JWS string.
 * Returns null if the JWT header is malformed, not RS256, or lacks a valid `kid`.
 */
export function extractJwtKid(credential: string): string | null {
  const parts = credential.split('.');
  if (parts.length !== 3 || !parts[0]) return null;
  try {
    const header = JSON.parse(textDecoder.decode(fromBase64Url(parts[0]))) as JwtHeader;
    if (
      header.alg !== 'RS256' ||
      typeof header.kid !== 'string' ||
      !header.kid ||
      header.kid.length > 128
    ) {
      return null;
    }
    return header.kid;
  } catch {
    return null;
  }
}

/**
 * Cryptographically verifies a Google GIS ID token (RS256) against Google's public JWKS.
 * Discards email, real name, and avatar claims immediately and returns only minimal verified identity fields.
 */
export async function verifyGoogleIdTokenWithJwks(
  credential: string,
  expectedClientId: string,
  jwks: GoogleJwksResponse,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<VerifiedGoogleClaims | null> {
  const parts = credential.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: JwtHeader;
  let claims: RawGoogleIdClaims;
  try {
    header = JSON.parse(textDecoder.decode(fromBase64Url(headerB64))) as JwtHeader;
    claims = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64))) as RawGoogleIdClaims;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const jwk = jwks.keys.find(
    (k) =>
      k.kid === header.kid &&
      k.kty === 'RSA' &&
      (!k.use || k.use === 'sig') &&
      (!k.alg || k.alg === 'RS256'),
  );
  if (!jwk) return null;

  const iss = claims.iss;
  if (
    (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') ||
    claims.aud !== expectedClientId ||
    typeof claims.sub !== 'string' ||
    claims.sub.length < 4 ||
    claims.sub.length > 255 ||
    typeof claims.exp !== 'number' ||
    claims.exp < nowSec - 60 ||
    (typeof claims.nbf === 'number' && claims.nbf > nowSec + 60)
  ) {
    return null;
  }

  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigBytes = fromBase64Url(sigB64);
    const signingInput = textEncoder.encode(`${headerB64}.${payloadB64}`);
    const signatureBuffer = new Uint8Array(sigBytes).buffer;
    const validSig = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      signatureBuffer,
      signingInput,
    );
    if (!validSig) return null;

    return {
      sub: claims.sub,
      aud: claims.aud,
      iss,
      exp: claims.exp,
    };
  } catch {
    return null;
  }
}
