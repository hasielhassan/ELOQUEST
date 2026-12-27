/**
 * Static-asset Seasonal Bot Pack loader (zero D1 / Worker runtime cost).
 *
 * Fetches `/packs/manifest.json` and active pack JSON files from static hosting
 * (cached offline by Workbox `eloquest-packs` StaleWhileRevalidate strategy),
 * filters by `activeWindow`, and defensively validates every `BotProfile` so
 * malformed assets or offline misses never crash the UI.
 */

import type { Locale } from '../../core/storage/types';
import { assetUrl } from '../../core/utils/assets';
import { BOT_OPENING_BOOKS } from './openingBooks';
import type {
  BotAccentToken,
  BotActiveWindow,
  BotLocaleCopy,
  BotPackManifest,
  BotProfile,
  BotStyleProfile,
  BotTier,
  BotTimingProfile,
  BotTraits,
} from './types';

export interface SeasonalPackManifestEntry extends BotPackManifest {
  url: string;
}

export interface SeasonalPackIndex {
  schemaVersion: number;
  updatedAt?: string;
  packs: SeasonalPackManifestEntry[];
}

export interface LoadSeasonalBotsOptions {
  /** When true, ignores `activeWindow` filtering and returns all valid packs. */
  includeAll?: boolean;
  /** Override current timestamp (ms since epoch) for deterministic filtering/testing. */
  nowMs?: number;
  /** Locale used for returned `packNames` labels (defaults to `'en'`). */
  locale?: Locale;
  signal?: AbortSignal;
  /** Optional fetch implementation override (useful for unit tests). */
  fetchImpl?: typeof fetch;
  /** Optional custom manifest URL (defaults to `assetUrl('packs/manifest.json')`). */
  manifestUrl?: string;
}

export interface SeasonalBotsLoadResult {
  bots: BotProfile[];
  packNames: string[];
}

const VALID_TIERS = new Set<BotTier>(['salon', 'club', 'strategist', 'master']);
const VALID_ACCENTS = new Set<BotAccentToken>(['forest', 'gold', 'coral']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown, minLength: number = 1): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= minLength &&
    value.every((item) => isNonEmptyString(item))
  );
}

function parseActiveWindow(raw: unknown): BotActiveWindow | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.fromIso) || !isNonEmptyString(raw.toIso)) return null;
  const fromMs = Date.parse(raw.fromIso);
  const toMs = Date.parse(raw.toIso);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return null;
  }
  return { fromIso: raw.fromIso, toIso: raw.toIso };
}

function parseLocaleRecord(raw: unknown): Record<Locale, string> | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.en) || !isNonEmptyString(raw.es)) return null;
  return { en: raw.en.trim(), es: raw.es.trim() };
}

function parseBotLocaleCopy(raw: unknown): BotLocaleCopy | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.tagline) || !isNonEmptyString(raw.bio)) return null;
  if (
    !isStringArray(raw.openingLines) ||
    !isStringArray(raw.blunderLines) ||
    !isStringArray(raw.brilliantLines) ||
    !isStringArray(raw.winLines) ||
    !isStringArray(raw.lossLines)
  ) {
    return null;
  }
  return {
    tagline: raw.tagline.trim(),
    bio: raw.bio.trim(),
    openingLines: raw.openingLines.map((s) => s.trim()),
    blunderLines: raw.blunderLines.map((s) => s.trim()),
    brilliantLines: raw.brilliantLines.map((s) => s.trim()),
    winLines: raw.winLines.map((s) => s.trim()),
    lossLines: raw.lossLines.map((s) => s.trim()),
  };
}

function parseTraits(raw: unknown): BotTraits | null {
  if (!isRecord(raw)) return null;
  const keys: Array<keyof BotTraits> = [
    'aggression',
    'tacticalSharpness',
    'exchangeAppetite',
    'positionalControl',
    'endgamePrecision',
    'contempt',
  ];
  for (const key of keys) {
    const val = raw[key];
    if (!isFiniteNumber(val) || val < -1 || val > 1) return null;
  }
  return {
    aggression: raw.aggression as number,
    tacticalSharpness: raw.tacticalSharpness as number,
    exchangeAppetite: raw.exchangeAppetite as number,
    positionalControl: raw.positionalControl as number,
    endgamePrecision: raw.endgamePrecision as number,
    contempt: raw.contempt as number,
  };
}

function parseTimingMs(raw: unknown): BotTimingProfile | null {
  if (!isRecord(raw)) return null;
  const { book, recapture, normal, complex } = raw;
  if (
    !isFiniteNumber(book) ||
    !isFiniteNumber(recapture) ||
    !isFiniteNumber(normal) ||
    !isFiniteNumber(complex)
  ) {
    return null;
  }
  if (book <= 0 || recapture <= 0 || normal <= 0 || complex <= 0) {
    return null;
  }
  return { book, recapture, normal, complex };
}

function parseStyle(raw: unknown): BotStyleProfile | null {
  if (!isRecord(raw)) return null;
  const {
    searchDepth,
    multiPV,
    targetAcpl,
    maxBlunderCp,
    blunderRate,
    softmaxTemp,
  } = raw;

  if (
    !isFiniteNumber(searchDepth) ||
    searchDepth < 1 ||
    searchDepth > 20 ||
    !isFiniteNumber(multiPV) ||
    multiPV < 1 ||
    multiPV > 20 ||
    !isFiniteNumber(targetAcpl) ||
    targetAcpl <= 0 ||
    !isFiniteNumber(maxBlunderCp) ||
    maxBlunderCp < 0 ||
    !isFiniteNumber(blunderRate) ||
    blunderRate < 0 ||
    blunderRate > 1 ||
    !isFiniteNumber(softmaxTemp) ||
    softmaxTemp <= 0
  ) {
    return null;
  }

  const traits = parseTraits(raw.traits);
  const timingMs = parseTimingMs(raw.timingMs);
  if (!traits || !timingMs) return null;

  return {
    searchDepth,
    multiPV,
    targetAcpl,
    maxBlunderCp,
    blunderRate,
    softmaxTemp,
    traits,
    timingMs,
  };
}

/**
 * Restricts pack JSON URLs to local static `/packs/*.json` paths to avoid cross-origin fetches.
 */
export function resolveSafePackUrl(rawUrl: string): string | null {
  if (!isNonEmptyString(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.includes('..') || /^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
    return null;
  }
  const normalized = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
  if (!normalized.startsWith('packs/') || !normalized.endsWith('.json')) {
    return null;
  }
  return assetUrl(normalized);
}

/**
 * Defensively validates an unknown JSON payload against the `BotProfile` schema.
 */
export function validateBotProfile(raw: unknown): BotProfile | null {
  if (!isRecord(raw)) return null;

  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.packId) ||
    !isNonEmptyString(raw.name) ||
    !isNonEmptyString(raw.era) ||
    !isNonEmptyString(raw.initials) ||
    !isNonEmptyString(raw.openingBookId)
  ) {
    return null;
  }

  if (!VALID_TIERS.has(raw.tier as BotTier)) return null;
  if (!VALID_ACCENTS.has(raw.accentToken as BotAccentToken)) return null;

  // Ensure referenced opening book exists in our validated catalog
  if (!BOT_OPENING_BOOKS[raw.openingBookId]) return null;

  if (
    !isFiniteNumber(raw.estimatedElo) ||
    raw.estimatedElo < 400 ||
    raw.estimatedElo > 3200
  ) {
    return null;
  }

  if (
    !Array.isArray(raw.eloRange) ||
    raw.eloRange.length !== 2 ||
    !isFiniteNumber(raw.eloRange[0]) ||
    !isFiniteNumber(raw.eloRange[1]) ||
    raw.eloRange[0] >= raw.eloRange[1]
  ) {
    return null;
  }

  let avatarUrl: string | undefined;
  if (raw.avatarUrl !== undefined) {
    if (!isNonEmptyString(raw.avatarUrl)) return null;
    const trimmedAvatar = raw.avatarUrl.trim();
    if (
      trimmedAvatar.includes('..') ||
      !/^(?:\/|https:\/\/)/i.test(trimmedAvatar)
    ) {
      return null;
    }
    avatarUrl = trimmedAvatar;
  }

  const activeWindow = parseActiveWindow(raw.activeWindow);
  if (activeWindow === null) return null;

  const style = parseStyle(raw.style);
  if (!style) return null;

  if (!isRecord(raw.copy)) return null;
  const enCopy = parseBotLocaleCopy(raw.copy.en);
  const esCopy = parseBotLocaleCopy(raw.copy.es);
  if (!enCopy || !esCopy) return null;

  return {
    id: raw.id.trim(),
    packId: raw.packId.trim(),
    name: raw.name.trim(),
    era: raw.era.trim(),
    estimatedElo: raw.estimatedElo,
    eloRange: [raw.eloRange[0], raw.eloRange[1]] as const,
    tier: raw.tier as BotTier,
    initials: raw.initials.trim(),
    accentToken: raw.accentToken as BotAccentToken,
    ...(avatarUrl ? { avatarUrl } : {}),
    openingBookId: raw.openingBookId.trim(),
    ...(typeof raw.supportsBlindfold === 'boolean'
      ? { supportsBlindfold: raw.supportsBlindfold }
      : {}),
    ...(activeWindow ? { activeWindow } : {}),
    style,
    copy: {
      en: enCopy,
      es: esCopy,
    },
  };
}

function validateManifestEntry(raw: unknown): SeasonalPackManifestEntry | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.version) ||
    !isNonEmptyString(raw.url)
  ) {
    return null;
  }
  if (!resolveSafePackUrl(raw.url)) return null;
  if (!VALID_ACCENTS.has(raw.accentToken as BotAccentToken)) return null;
  if (!isFiniteNumber(raw.botCount) || raw.botCount < 0) return null;

  const name = parseLocaleRecord(raw.name);
  const description = parseLocaleRecord(raw.description);
  if (!name || !description) return null;

  const activeWindow = parseActiveWindow(raw.activeWindow);
  if (activeWindow === null) return null;

  return {
    id: raw.id.trim(),
    version: raw.version.trim(),
    url: raw.url.trim(),
    name,
    description,
    accentToken: raw.accentToken as BotAccentToken,
    ...(activeWindow ? { activeWindow } : {}),
    botCount: raw.botCount,
  };
}

/**
 * Checks whether a seasonal pack window is currently active.
 * Always returns `true` when `window` is omitted; returns `false` on malformed dates.
 */
export function isPackActive(
  window?: BotActiveWindow | null,
  nowMs: number = Date.now(),
): boolean {
  if (!window) return true;
  const fromMs = Date.parse(window.fromIso);
  const toMs = Date.parse(window.toIso);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return false;
  }
  return nowMs >= fromMs && nowMs <= toMs;
}

/**
 * Fetches and validates `/packs/manifest.json` from static assets.
 * Gracefully returns `null` when offline/uncached or if the JSON is malformed.
 */
export async function fetchSeasonalPackManifest(
  signal?: AbortSignal,
  fetchImpl: typeof fetch = globalThis.fetch,
  manifestUrl: string = assetUrl('packs/manifest.json'),
): Promise<SeasonalPackIndex | null> {
  if (typeof fetchImpl !== 'function') return null;

  try {
    const response = await fetchImpl(manifestUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;

    const raw: unknown = await response.json();
    if (!isRecord(raw) || !Array.isArray(raw.packs)) return null;

    const packs: SeasonalPackManifestEntry[] = [];
    const seenPackIds = new Set<string>();
    for (const item of raw.packs) {
      const entry = validateManifestEntry(item);
      if (entry && !seenPackIds.has(entry.id)) {
        seenPackIds.add(entry.id);
        packs.push(entry);
      }
    }

    return {
      schemaVersion: isFiniteNumber(raw.schemaVersion) ? raw.schemaVersion : 1,
      ...(isNonEmptyString(raw.updatedAt) ? { updatedAt: raw.updatedAt } : {}),
      packs,
    };
  } catch {
    return null;
  }
}

/**
 * Loads all currently active static-asset seasonal bot packs, defensively validating
 * every `BotProfile` and returning empty lists when offline or uncached.
 */
export async function loadActiveSeasonalBots(
  opts: LoadSeasonalBotsOptions = {},
): Promise<SeasonalBotsLoadResult> {
  const {
    includeAll = false,
    nowMs = Date.now(),
    locale = 'en',
    signal,
    fetchImpl = globalThis.fetch,
    manifestUrl,
  } = opts;

  if (typeof fetchImpl !== 'function') {
    return { bots: [], packNames: [] };
  }

  const index = await fetchSeasonalPackManifest(signal, fetchImpl, manifestUrl);
  if (!index || index.packs.length === 0) {
    return { bots: [], packNames: [] };
  }

  const eligibleEntries = index.packs.filter(
    (entry) => includeAll || isPackActive(entry.activeWindow, nowMs),
  );
  if (eligibleEntries.length === 0) {
    return { bots: [], packNames: [] };
  }

  const packFetches = await Promise.allSettled(
    eligibleEntries.map(async (entry) => {
      const safeUrl = resolveSafePackUrl(entry.url);
      if (!safeUrl) return { entry, bots: [] as BotProfile[] };

      const res = await fetchImpl(safeUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!res.ok) return { entry, bots: [] as BotProfile[] };

      const payload: unknown = await res.json();
      if (!isRecord(payload) || !Array.isArray(payload.bots)) {
        return { entry, bots: [] as BotProfile[] };
      }

      const validBots: BotProfile[] = [];
      for (const candidate of payload.bots) {
        const validated = validateBotProfile(candidate);
        if (!validated) continue;
        if (!includeAll && !isPackActive(validated.activeWindow, nowMs)) {
          continue;
        }
        validBots.push(validated);
      }
      return { entry, bots: validBots };
    }),
  );

  const bots: BotProfile[] = [];
  const packNames: string[] = [];
  const seenBotIds = new Set<string>();

  for (const outcome of packFetches) {
    if (outcome.status !== 'fulfilled') continue;
    const { entry, bots: packBots } = outcome.value;
    let addedFromPack = 0;

    for (const bot of packBots) {
      if (seenBotIds.has(bot.id)) continue;
      seenBotIds.add(bot.id);
      bots.push(bot);
      addedFromPack += 1;
    }

    if (addedFromPack > 0) {
      packNames.push(entry.name[locale] ?? entry.name.en);
    }
  }

  return { bots, packNames };
}
