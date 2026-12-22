import { describe, expect, it } from 'vitest';
import {
  buildCookieHeader,
  generatePlayerTag,
  generateRoomCode,
  hmacSha256Hex,
  parseCookies,
  sha256Base64Url,
  signToken,
  timingSafeEqualStrings,
  toBase64Url,
  verifyToken,
} from '../../../worker/crypto';
import {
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
    const token = await signToken(secret, { pid: 'player-uuid-1' }, 3600, nowMs);

    const verified = await verifyToken<{ pid: string }>(secret, token, nowMs + 10_000);
    expect(verified).toEqual({ pid: 'player-uuid-1' });

    // Tampered token fails
    const tampered = `${token.slice(0, -2)}aa`;
    expect(await verifyToken(secret, tampered, nowMs + 10_000)).toBeNull();

    // Expired token fails
    expect(await verifyToken(secret, token, nowMs + 4000 * 1000)).toBeNull();

    // Wrong secret fails
    expect(await verifyToken('different-secret', token, nowMs + 10_000)).toBeNull();
  });

  it('generates unambiguous room codes, 4-digit #tags, PKCE hashes, and HttpOnly cookies', async () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode(6);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      const tag = generatePlayerTag();
      expect(tag).toMatch(/^\d{4}$/);
      expect(Number(tag)).toBeGreaterThanOrEqual(1000);
    }

    const challenge = await sha256Base64Url('pkce-test-verifier');
    expect(challenge.length).toBeGreaterThan(30);
    expect(challenge).not.toContain('+');
    expect(challenge).not.toContain('/');
    expect(challenge).not.toContain('=');

    expect(await timingSafeEqualStrings('abc123', 'abc123')).toBe(true);
    expect(await timingSafeEqualStrings('abc123', 'abc124')).toBe(false);

    const header = buildCookieHeader('eq_session', 'tok.sig', {
      maxAgeSeconds: 3600,
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    });
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Lax');

    const parsed = parseCookies('foo=1; eq_session=tok.sig; bar=baz');
    expect(parsed.eq_session).toBe('tok.sig');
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
  });
});
