import { describe, expect, it } from 'vitest';
import {
  assertSameOrigin,
  buildCookieHeader,
  clearSessionCookieHeaders,
  createSessionCookieHeader,
  generatePlayerTag,
  generateRoomCode,
  hmacSha256Hex,
  LEGACY_SESSION_COOKIE_NAME,
  parseCookies,
  readSessionClaims,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signToken,
  timingSafeEqualStrings,
  toBase64Url,
  verifyToken,
} from '../../../worker/crypto';
import {
  extractJwtKid,
  verifyGoogleIdTokenWithJwks,
  type GoogleJwk,
} from '../../../worker/jwks';
import {
  getIsoWeekKey,
  isValidDisplayNameInput,
  sanitizeDisplayName,
  validateCheckinDelta,
} from '../../../worker/validation';
import {
  getPrivacyPolicy,
  getTermsOfService,
  OPEN_SOURCE_LICENSES,
} from '../legal/legalContent';

describe('Worker Crypto & Zero-PII Identity Helpers', () => {
  it('produces deterministic keyed HMAC-SHA256 hashes that never leak raw subject IDs', async () => {
    const h1 = await hmacSha256Hex('pepper-secret-a', 'google:109876543210');
    const h2 = await hmacSha256Hex('pepper-secret-a', 'google:109876543210');
    const h3 = await hmacSha256Hex('pepper-secret-b', 'google:109876543210');

    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toContain('109876543210');
  });

  it('signs, verifies, and rejects tampered or expired session tokens', async () => {
    const secret = 'test-session-secret-32-bytes-long!!';
    const nowMs = 1_800_000_000_000;
    const token = await signToken(secret, { pid: 'player-uuid-1', sv: 2 }, 3600, nowMs);

    const verified = await verifyToken<{ pid: string; sv?: number }>(
      secret,
      token,
      nowMs + 10_000,
    );
    expect(verified).toEqual({ pid: 'player-uuid-1', sv: 2 });

    // Tampered token fails
    const tampered = `${token.slice(0, -2)}aa`;
    expect(await verifyToken(secret, tampered, nowMs + 10_000)).toBeNull();

    // Expired token fails
    expect(await verifyToken(secret, token, nowMs + 4000 * 1000)).toBeNull();

    // Wrong secret fails
    expect(await verifyToken('different-secret', token, nowMs + 10_000)).toBeNull();
  });

  it('generates unambiguous room codes, 4-digit #tags, and safely parses malformed cookies', async () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode(6);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      const tag = generatePlayerTag();
      expect(tag).toMatch(/^\d{4}$/);
      expect(Number(tag)).toBeGreaterThanOrEqual(1000);
    }

    expect(await timingSafeEqualStrings('abc123', 'abc123')).toBe(true);
    expect(await timingSafeEqualStrings('abc123', 'abc124')).toBe(false);

    const header = buildCookieHeader(SESSION_COOKIE_NAME, 'tok.sig', {
      maxAgeSeconds: SESSION_TTL_SECONDS,
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
    });
    expect(header).toContain('__Host-eq_session=tok.sig');
    expect(header).toContain('Path=/');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Strict');
    expect(header).toContain(`Max-Age=${60 * 60 * 24 * 14}`);

    const parsed = parseCookies('foo=1; __Host-eq_session=tok.sig; bar=baz');
    expect(parsed[SESSION_COOKIE_NAME]).toBe('tok.sig');

    // Malformed percent encodings must fall back cleanly instead of throwing URIError
    const malformed = parseCookies('bad=%E0%A4%A; ok=hello%20world; trailing=%');
    expect(malformed.bad).toBe('%E0%A4%A');
    expect(malformed.ok).toBe('hello world');
    expect(malformed.trailing).toBe('%');
  });

  it('issues __Host-eq_session with SameSite=Strict on HTTPS, falls back on local HTTP, and dual-clears on logout', async () => {
    const secret = 'session-secret-for-cookie-tests-1234';
    const httpsReq = new Request('https://eloquest.hasielhassan.com/api/auth/google/verify', {
      method: 'POST',
    });
    const httpsCookie = await createSessionCookieHeader(httpsReq, secret, 'player-1', 3);
    expect(httpsCookie.startsWith('__Host-eq_session=')).toBe(true);
    expect(httpsCookie).toContain('SameSite=Strict');
    expect(httpsCookie).toContain('Secure');
    expect(httpsCookie).toContain('HttpOnly');
    expect(httpsCookie).toContain('Path=/');
    expect(httpsCookie).not.toContain('Domain=');
    expect(httpsCookie).toContain(`Max-Age=${60 * 60 * 24 * 14}`);

    // Reading __Host-eq_session preserves pid and sv
    const tokenVal = decodeURIComponent(httpsCookie.split(';')[0].split('=')[1]);
    const authedReq = new Request('https://eloquest.hasielhassan.com/api/me', {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenVal}` },
    });
    expect(await readSessionClaims(authedReq, { SESSION_SECRET: secret })).toEqual({
      pid: 'player-1',
      sv: 3,
    });

    // Legacy eq_session cookie is still readable during transition
    const legacyReq = new Request('https://eloquest.hasielhassan.com/api/me', {
      headers: { Cookie: `${LEGACY_SESSION_COOKIE_NAME}=${tokenVal}` },
    });
    expect(await readSessionClaims(legacyReq, { SESSION_SECRET: secret })).toEqual({
      pid: 'player-1',
      sv: 3,
    });

    // Local HTTP dev uses eq_session without Secure so browsers accept it on localhost
    const localReq = new Request('http://localhost:8787/api/auth/google/verify', {
      method: 'POST',
    });
    const localCookie = await createSessionCookieHeader(localReq, secret, 'player-1', 1);
    expect(localCookie.startsWith('eq_session=')).toBe(true);
    expect(localCookie).toContain('SameSite=Strict');
    expect(localCookie).not.toContain('Secure');

    // Clearing cookies on HTTPS emits dual Set-Cookie headers for both __Host-eq_session and eq_session
    const clearHttps = clearSessionCookieHeaders(httpsReq);
    expect(clearHttps).toHaveLength(2);
    expect(clearHttps[0]).toContain('__Host-eq_session=');
    expect(clearHttps[0]).toContain('Max-Age=0');
    expect(clearHttps[0]).toContain('SameSite=Strict');
    expect(clearHttps[1]).toContain('eq_session=');
    expect(clearHttps[1]).toContain('Max-Age=0');
  });

  it('enforces same-origin CSRF / CSWSH checks via assertSameOrigin', () => {
    const prodEnv = { APP_ORIGIN: 'https://eloquest.hasielhassan.com' };

    // Valid production same-origin POST
    expect(
      assertSameOrigin(
        new Request('https://eloquest.hasielhassan.com/api/rooms', {
          method: 'POST',
          headers: {
            Origin: 'https://eloquest.hasielhassan.com',
            'Sec-Fetch-Site': 'same-origin',
          },
        }),
        prodEnv,
      ),
    ).toBe(true);

    // Cross-origin attacker rejected
    expect(
      assertSameOrigin(
        new Request('https://eloquest.hasielhassan.com/api/rooms', {
          method: 'POST',
          headers: {
            Origin: 'https://evil.example',
            'Sec-Fetch-Site': 'cross-site',
          },
        }),
        prodEnv,
      ),
    ).toBe(false);

    // Sec-Fetch-Site: cross-site rejected even if Origin spoofed
    expect(
      assertSameOrigin(
        new Request('https://eloquest.hasielhassan.com/api/rooms', {
          method: 'POST',
          headers: {
            Origin: 'https://eloquest.hasielhassan.com',
            'Sec-Fetch-Site': 'cross-site',
          },
        }),
        prodEnv,
      ),
    ).toBe(false);

    // Missing Origin rejected
    expect(
      assertSameOrigin(
        new Request('https://eloquest.hasielhassan.com/api/account', {
          method: 'DELETE',
        }),
        prodEnv,
      ),
    ).toBe(false);

    // Localhost dev origins rejected against production HTTPS target
    expect(
      assertSameOrigin(
        new Request('https://eloquest.hasielhassan.com/api/rooms', {
          method: 'POST',
          headers: { Origin: 'http://localhost:5173' },
        }),
        prodEnv,
      ),
    ).toBe(false);

    // Localhost Vite dev origin allowed against local Worker dev server
    expect(
      assertSameOrigin(
        new Request('http://localhost:8787/api/rooms', {
          method: 'POST',
          headers: {
            Origin: 'http://localhost:5173',
            'Sec-Fetch-Site': 'same-site',
          },
        }),
        prodEnv,
      ),
    ).toBe(true);

    // 127.0.0.1 dev origin allowed against local 127.0.0.1 target
    expect(
      assertSameOrigin(
        new Request('http://127.0.0.1:8787/api/rooms/ABC123/ws', {
          method: 'GET',
          headers: { Origin: 'http://127.0.0.1:5173' },
        }),
        prodEnv,
      ),
    ).toBe(true);
  });
});

describe('Cloud Check-In Anti-Spoofing & Display Name Validation', () => {
  it('sanitizes display names and rejects invalid lengths', () => {
    expect(sanitizeDisplayName('  Magnus   <script>  ')).toBe('Magnus script');
    expect(sanitizeDisplayName('a')).toBe('Player');
    expect(isValidDisplayNameInput('KnightRider')).toBe(true);
    expect(isValidDisplayNameInput('A')).toBe(false);
    expect(isValidDisplayNameInput('x'.repeat(25))).toBe(false);
  });

  it('bounds spoofed JSON backup check-ins while smoothly syncing legitimate progress', () => {
    const now = Date.UTC(2026, 11, 22, 12, 0, 0);
    const week = getIsoWeekKey(now);
    expect(week).toMatch(/^2026-W\d{2}$/);

    // First check-in with spoofed JSON backup (xp: 999999, elo: 2600) is cleanly clamped
    const initial = validateCheckinDelta(
      {
        trainingElo: 800,
        trainingRd: 240,
        xp: 50,
        weeklyXp: 0,
        weekKey: week,
        gamesPlayed: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        lastCheckinAt: 0,
      },
      {
        trainingElo: 2600,
        trainingRd: 60,
        xp: 999999,
        gamesPlayed: 500,
        wins: 500,
        draws: 0,
        losses: 0,
      },
      now,
    );
    expect(initial.clamped).toBe(true);
    expect(initial.xp).toBe(1550);
    expect(initial.trainingElo).toBe(2100);
    expect(initial.gamesPlayed).toBeLessThanOrEqual(50);

    // Subsequent normal check-in within bounds passes unclamped
    const normal = validateCheckinDelta(
      {
        trainingElo: 1100,
        trainingRd: 90,
        xp: 400,
        weeklyXp: 120,
        weekKey: week,
        gamesPlayed: 10,
        wins: 6,
        draws: 1,
        losses: 3,
        lastCheckinAt: now - 60_000,
      },
      {
        trainingElo: 1135,
        trainingRd: 85,
        xp: 520,
        gamesPlayed: 12,
        wins: 7,
        draws: 1,
        losses: 4,
      },
      now,
    );
    expect(normal.clamped).toBe(false);
    expect(normal.xp).toBe(520);
    expect(normal.weeklyXp).toBe(240);
    expect(normal.trainingElo).toBe(1135);

    // Week rollover resets weeklyXp cleanly
    const nextWeekNow = now + 10 * 86_400_000;
    const rollover = validateCheckinDelta(
      {
        trainingElo: 1135,
        trainingRd: 85,
        xp: 520,
        weeklyXp: 240,
        weekKey: week,
        gamesPlayed: 12,
        wins: 7,
        draws: 1,
        losses: 4,
        lastCheckinAt: now,
      },
      {
        trainingElo: 1140,
        trainingRd: 84,
        xp: 600,
        gamesPlayed: 13,
        wins: 8,
        draws: 1,
        losses: 4,
      },
      nextWeekNow,
    );
    expect(rollover.weekKey).not.toBe(week);
    expect(rollover.weeklyXp).toBe(80);
  });
});

describe('Legal & Open-Source Attributions', () => {
  it('provides complete bilingual privacy/terms docs and Stockfish GPLv3 attribution', () => {
    const enPrivacy = getPrivacyPolicy('en');
    const esPrivacy = getPrivacyPolicy('es');
    const enTerms = getTermsOfService('en');
    const esTerms = getTermsOfService('es');

    expect(enPrivacy.sections.length).toBeGreaterThanOrEqual(5);
    expect(esPrivacy.sections.length).toBeGreaterThanOrEqual(5);
    expect(enTerms.sections.length).toBeGreaterThanOrEqual(4);
    expect(esTerms.sections.length).toBeGreaterThanOrEqual(4);

    const stockfish = OPEN_SOURCE_LICENSES.find((l) => l.name.includes('Stockfish'));
    expect(stockfish?.license).toContain('GPLv3');
  });
});

describe('Google GIS RS256 JWKS ID-Token Verification', () => {
  it('cryptographically verifies valid RS256 ID tokens and rejects tampered, wrong-aud, or expired tokens', async () => {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const exportedPub = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as GoogleJwk;
    const jwks = { keys: [{ ...exportedPub, kid: 'test-kid-1', alg: 'RS256', use: 'sig' }] };

    const enc = new TextEncoder();
    const signJwt = async (payload: Record<string, unknown>, kid = 'test-kid-1') => {
      const h = toBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })));
      const p = toBase64Url(enc.encode(JSON.stringify(payload)));
      const sigBuf = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        keyPair.privateKey,
        enc.encode(`${h}.${p}`),
      );
      return `${h}.${p}.${toBase64Url(new Uint8Array(sigBuf))}`;
    };

    const nowSec = 1_800_000_000;
    const clientId = '123456-abc.apps.googleusercontent.com';

    // Valid token (even if Google includes email/name, verifier strips them and returns only sub/aud/iss/exp)
    const validJwt = await signJwt({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-user-99999',
      email: 'should-be-discarded@example.com',
      name: 'Should Be Discarded',
      exp: nowSec + 3600,
    });
    const verified = await verifyGoogleIdTokenWithJwks(validJwt, clientId, jwks, nowSec);
    expect(verified).toEqual({
      sub: 'google-user-99999',
      aud: clientId,
      iss: 'https://accounts.google.com',
      exp: nowSec + 3600,
    });
    expect('email' in (verified ?? {})).toBe(false);

    // Tampered payload rejected
    const [h, , s] = validJwt.split('.');
    const forgedPayload = toBase64Url(
      enc.encode(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: clientId,
          sub: 'attacker-sub',
          exp: nowSec + 3600,
        }),
      ),
    );
    expect(
      await verifyGoogleIdTokenWithJwks(`${h}.${forgedPayload}.${s}`, clientId, jwks, nowSec),
    ).toBeNull();

    // Wrong audience rejected
    const wrongAud = await signJwt({
      iss: 'https://accounts.google.com',
      aud: 'other-client.apps.googleusercontent.com',
      sub: 'google-user-99999',
      exp: nowSec + 3600,
    });
    expect(await verifyGoogleIdTokenWithJwks(wrongAud, clientId, jwks, nowSec)).toBeNull();

    // Expired token rejected
    const expired = await signJwt({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-user-99999',
      exp: nowSec - 120,
    });
    expect(await verifyGoogleIdTokenWithJwks(expired, clientId, jwks, nowSec)).toBeNull();

    // extractJwtKid extracts RS256 kid and rejects malformed or non-RS256 headers
    expect(extractJwtKid(validJwt)).toBe('test-kid-1');
    const hsHeader = toBase64Url(enc.encode(JSON.stringify({ alg: 'HS256', kid: 'test-kid-1' })));
    expect(extractJwtKid(`${hsHeader}.${validJwt.split('.')[1]}.${validJwt.split('.')[2]}`)).toBeNull();
    expect(extractJwtKid('not-a-jwt')).toBeNull();

    // JWK with use: 'enc' rejected
    const encJwks = { keys: [{ ...exportedPub, kid: 'test-kid-1', alg: 'RS256', use: 'enc' }] };
    expect(await verifyGoogleIdTokenWithJwks(validJwt, clientId, encJwks, nowSec)).toBeNull();

    // JWK with non-RS256 alg rejected
    const wrongAlgJwks = { keys: [{ ...exportedPub, kid: 'test-kid-1', alg: 'PS256', use: 'sig' }] };
    expect(await verifyGoogleIdTokenWithJwks(validJwt, clientId, wrongAlgJwks, nowSec)).toBeNull();

    // Overly long sub (> 255 chars) rejected
    const longSubJwt = await signJwt({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'u'.repeat(256),
      exp: nowSec + 3600,
    });
    expect(await verifyGoogleIdTokenWithJwks(longSubJwt, clientId, jwks, nowSec)).toBeNull();
  });
});
