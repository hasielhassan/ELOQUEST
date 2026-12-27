import { describe, expect, it } from 'vitest';
import manifestJson from '../../../public/packs/manifest.json';
import packJson from '../../../public/packs/legends-season.json';
import { HISTORICAL_BOTS } from '../../data/bots/historicalBots';
import { BOT_OPENING_BOOKS } from '../../data/bots/openingBooks';
import {
  fetchSeasonalPackManifest,
  isPackActive,
  loadActiveSeasonalBots,
  resolveSafePackUrl,
  validateBotProfile,
} from '../../data/bots/seasonalPacks';

function createStaticFetchMock(
  routes: Record<string, { ok?: boolean; status?: number; json?: unknown; rawError?: boolean }>,
): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    const hit = routes[url];
    if (!hit) {
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: 'not found' }),
      } as Response;
    }
    if (hit.rawError) {
      throw new Error('Network unavailable');
    }
    return {
      ok: hit.ok ?? true,
      status: hit.status ?? 200,
      json: async () => hit.json,
    } as Response;
  }) as typeof fetch;
}

describe('Static-asset seasonal bot packs (public/packs/*)', () => {
  it('validates public/packs/manifest.json and public/packs/legends-season.json schema and invariants', () => {
    expect(manifestJson.schemaVersion).toBe(1);
    expect(Array.isArray(manifestJson.packs)).toBe(true);
    expect(manifestJson.packs).toHaveLength(1);

    const entry = manifestJson.packs[0];
    expect(entry.id).toBe('legends-season-2026');
    expect(entry.url).toBe('/packs/legends-season.json');
    expect(entry.botCount).toBe(3);
    expect(isPackActive(entry.activeWindow, Date.parse('2026-12-26T12:00:00Z'))).toBe(true);
    expect(isPackActive(entry.activeWindow, Date.parse('2027-06-15T00:00:00Z'))).toBe(true);

    expect(packJson.manifest.id).toBe(entry.id);
    expect(Array.isArray(packJson.bots)).toBe(true);
    expect(packJson.bots).toHaveLength(3);

    const coreBotIds = new Set(HISTORICAL_BOTS.map((b) => b.id));
    const loadedIds: string[] = [];

    for (const rawBot of packJson.bots) {
      const bot = validateBotProfile(rawBot);
      expect(bot, `Bot failed validation: ${rawBot?.id}`).not.toBeNull();
      if (!bot) continue;

      loadedIds.push(bot.id);
      expect(coreBotIds.has(bot.id)).toBe(false);
      expect(bot.packId).toBe(entry.id);
      expect(BOT_OPENING_BOOKS[bot.openingBookId]).toBeDefined();
      expect(bot.era).not.toContain('—');

      // Style & timing invariants matching core bots
      expect(bot.style.searchDepth).toBeGreaterThanOrEqual(6);
      expect(bot.style.searchDepth).toBeLessThanOrEqual(10);
      expect(bot.style.multiPV).toBeGreaterThanOrEqual(4);
      expect(bot.style.multiPV).toBeLessThanOrEqual(10);
      const { book, recapture, normal, complex } = bot.style.timingMs;
      expect(book).toBeLessThanOrEqual(recapture);
      expect(recapture).toBeLessThan(normal);
      expect(normal).toBeLessThan(complex);

      // Complete EN + ES copy without em dashes
      for (const locale of ['en', 'es'] as const) {
        const copy = bot.copy[locale];
        expect(copy.tagline).not.toContain('—');
        expect(copy.bio).not.toContain('—');
        expect(copy.openingLines.length).toBeGreaterThanOrEqual(2);
        expect(copy.blunderLines.length).toBeGreaterThanOrEqual(2);
        expect(copy.brilliantLines.length).toBeGreaterThanOrEqual(2);
        expect(copy.winLines.length).toBeGreaterThanOrEqual(2);
        expect(copy.lossLines.length).toBeGreaterThanOrEqual(2);
        for (const line of [
          ...copy.openingLines,
          ...copy.blunderLines,
          ...copy.brilliantLines,
          ...copy.winLines,
          ...copy.lossLines,
        ]) {
          expect(line).not.toContain('—');
        }
      }
    }

    expect(loadedIds).toEqual(['paul-morphy', 'vera-menchik', 'mikhail-tal']);
  });

  it('filters activeWindow accurately across boundaries, omitted windows, and malformed dates', () => {
    expect(isPackActive(undefined, Date.parse('2026-06-01T00:00:00Z'))).toBe(true);
    expect(isPackActive(null, Date.parse('2026-06-01T00:00:00Z'))).toBe(true);

    const window = {
      fromIso: '2026-01-01T00:00:00Z',
      toIso: '2026-12-31T23:59:59Z',
    };

    expect(isPackActive(window, Date.parse('2025-12-31T23:59:59Z'))).toBe(false);
    expect(isPackActive(window, Date.parse('2026-01-01T00:00:00Z'))).toBe(true);
    expect(isPackActive(window, Date.parse('2026-07-15T12:00:00Z'))).toBe(true);
    expect(isPackActive(window, Date.parse('2026-12-31T23:59:59Z'))).toBe(true);
    expect(isPackActive(window, Date.parse('2027-01-01T00:00:00Z'))).toBe(false);

    // Malformed or inverted windows must safely evaluate false
    expect(isPackActive({ fromIso: 'not-a-date', toIso: '2027-01-01T00:00:00Z' })).toBe(false);
    expect(
      isPackActive({
        fromIso: '2027-01-01T00:00:00Z',
        toIso: '2026-01-01T00:00:00Z',
      }),
    ).toBe(false);
  });

  it('loads active seasonal bots with localized pack names and honors includeAll/nowMs', async () => {
    const mockFetch = createStaticFetchMock({
      '/packs/manifest.json': { json: manifestJson },
      '/packs/legends-season.json': { json: packJson },
    });

    const activeEn = await loadActiveSeasonalBots({
      nowMs: Date.parse('2026-12-26T12:00:00Z'),
      locale: 'en',
      fetchImpl: mockFetch,
    });
    expect(activeEn.bots.map((b) => b.id)).toEqual([
      'paul-morphy',
      'vera-menchik',
      'mikhail-tal',
    ]);
    expect(activeEn.packNames).toEqual(['Grandmaster Legends Season']);

    const activeEs = await loadActiveSeasonalBots({
      nowMs: Date.parse('2026-12-26T12:00:00Z'),
      locale: 'es',
      fetchImpl: mockFetch,
    });
    expect(activeEs.packNames).toEqual(['Temporada de Leyendas']);

    // Outside active window -> empty when includeAll is false
    const expired = await loadActiveSeasonalBots({
      nowMs: Date.parse('2029-01-01T00:00:00Z'),
      fetchImpl: mockFetch,
    });
    expect(expired).toEqual({ bots: [], packNames: [] });

    // Outside active window -> loaded when includeAll is true
    const forced = await loadActiveSeasonalBots({
      nowMs: Date.parse('2029-01-01T00:00:00Z'),
      includeAll: true,
      fetchImpl: mockFetch,
    });
    expect(forced.bots).toHaveLength(3);
  });

  it('rejects unsafe pack URLs and recovers gracefully from offline/malformed pack payloads', async () => {
    expect(resolveSafePackUrl('/packs/legends-season.json')).toBe('/packs/legends-season.json');
    expect(resolveSafePackUrl('https://evil.example/packs/bad.json')).toBeNull();
    expect(resolveSafePackUrl('/packs/../secret.json')).toBeNull();
    expect(resolveSafePackUrl('/api/packs.json')).toBeNull();

    // Offline network failure -> returns null / empty without throwing
    const offlineFetch = createStaticFetchMock({
      '/packs/manifest.json': { rawError: true },
    });
    expect(await fetchSeasonalPackManifest(undefined, offlineFetch)).toBeNull();
    expect(await loadActiveSeasonalBots({ fetchImpl: offlineFetch })).toEqual({
      bots: [],
      packNames: [],
    });

    // Partially malformed pack: 1 valid bot + 3 corrupted entries -> keeps only valid bot
    const corruptedPackFetch = createStaticFetchMock({
      '/packs/manifest.json': { json: manifestJson },
      '/packs/legends-season.json': {
        json: {
          manifest: packJson.manifest,
          bots: [
            packJson.bots[0],
            { id: 'broken-bot', name: 'Missing Fields' },
            {
              ...packJson.bots[1],
              id: 'bad-book-bot',
              openingBookId: 'nonexistent-book',
            },
            {
              ...packJson.bots[2],
              id: 'bad-trait-bot',
              style: {
                ...packJson.bots[2].style,
                traits: {
                  ...packJson.bots[2].style.traits,
                  aggression: 99,
                },
              },
            },
          ],
        },
      },
    });

    const partial = await loadActiveSeasonalBots({
      nowMs: Date.parse('2026-12-26T12:00:00Z'),
      fetchImpl: corruptedPackFetch,
    });
    expect(partial.bots.map((b) => b.id)).toEqual(['paul-morphy']);
    expect(partial.packNames).toEqual(['Grandmaster Legends Season']);
  });
});
