/**
 * Tier 3 opt-in strictly capped Cloudflare Workers AI post-game summary provider
 * (`tier3-edge-ai`).
 *
 * Strict architectural & cost-control invariants:
 * - Post-game summaries ONLY for signed-in users (NEVER called per-move or for bot banter).
 * - Sends ONLY allowlisted structured `GameReviewSummary` facts JSON to
 *   `POST /api/coach/summary` (never raw FEN strings, PGN, or user PII).
 * - Tracks server-enforced daily quota (`remainingToday`) and degrades gracefully on
 *   HTTP 429, HTTP 401, `{ available: false }`, or offline/static deployments without throwing.
 */

import type { Locale, PieceColor } from '../storage/types';
import type { GameReviewSummary } from '../training/CoachAdvisor';
import type {
  CoachLlmGenerateOptions,
  CoachLlmProvider,
  CoachLlmTier,
} from './CoachLlmService';

export const EDGE_COACH_SUMMARY_ENDPOINT = '/api/coach/summary';
export const DEFAULT_MAX_EDGE_SUMMARIES_PER_DAY = 3;

// Detects accidental raw FEN board strings (8 slash-separated ranks).
const RAW_FEN_RE = /(?:[pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+/;

export interface EdgeGameSummaryFacts {
  openingName: string | null;
  whiteAccuracy: number;
  blackAccuracy: number;
  blunders: number;
  mistakes: number;
  brilliants: number;
  turningPoints: number[];
  result?: string;
  totalPlies?: number;
  playerColor?: PieceColor;
}

export interface EdgeGameSummaryPayload {
  openingName: string | null;
  whiteAccuracy: number;
  blackAccuracy: number;
  blunders: number;
  mistakes: number;
  brilliants: number;
  turningPoints: number[];
  result: string;
  locale: Locale;
}

export type EdgeGameSummaryUnavailableReason =
  | 'disabled'
  | 'unauthenticated'
  | 'quota_exceeded'
  | 'ai_binding_not_configured'
  | 'network_error'
  | 'invalid_payload'
  | 'aborted'
  | string;

export interface EdgeGameSummaryResponse {
  available: boolean;
  summary: string | null;
  remainingToday: number;
  reason?: EdgeGameSummaryUnavailableReason;
  model?: string;
}

export interface EdgeCoachQuotaState {
  remainingToday: number | null;
  exhausted: boolean;
  serverUnavailable: boolean;
  dayUtc: string;
  updatedAt: number | null;
}

export interface WorkersAiCoachProviderOptions {
  endpoint?: string;
  fetcher?: typeof fetch;
}

export interface RequestEdgeSummaryOptions {
  result?: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

function getCurrentUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function clampAccuracy(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(500, Math.round(value)));
}

function sanitizeShortText(value: string | null | undefined, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned || RAW_FEN_RE.test(cleaned)) return null;
  return cleaned.slice(0, maxLen);
}

function sanitizeTurningPoints(points: readonly number[] | undefined): number[] {
  if (!Array.isArray(points)) return [];
  const valid: number[] = [];
  for (const ply of points) {
    if (typeof ply === 'number' && Number.isFinite(ply) && ply >= 1 && ply <= 600) {
      valid.push(Math.round(ply));
    }
    if (valid.length >= 8) break;
  }
  return valid;
}

function isGameReviewSummary(
  input: GameReviewSummary | EdgeGameSummaryFacts,
): input is GameReviewSummary {
  return (
    typeof input === 'object' &&
    input !== null &&
    'caps' in input &&
    typeof input.caps === 'object' &&
    input.caps !== null
  );
}

/**
 * Converts a `GameReviewSummary` or `EdgeGameSummaryFacts` into the strict,
 * allowlisted JSON payload accepted by `POST /api/coach/summary` (zero FEN, zero PII).
 */
export function buildEdgeGameSummaryPayload(
  input: GameReviewSummary | EdgeGameSummaryFacts,
  locale: Locale,
  resultOverride?: string,
): EdgeGameSummaryPayload {
  if (isGameReviewSummary(input)) {
    const rawOpening = input.opening
      ? locale === 'es'
        ? input.opening.nameEs || input.opening.name
        : input.opening.name
      : null;

    return {
      openingName: sanitizeShortText(rawOpening, 120),
      whiteAccuracy: clampAccuracy(input.caps.whiteAccuracy),
      blackAccuracy: clampAccuracy(input.caps.blackAccuracy),
      blunders: clampCount(input.caps.counts.blunder),
      mistakes: clampCount(input.caps.counts.mistake),
      brilliants: clampCount(input.caps.counts.brilliant),
      turningPoints: sanitizeTurningPoints(input.turningPoints),
      result: sanitizeShortText(resultOverride, 32) ?? 'completed',
      locale,
    };
  }

  return {
    openingName: sanitizeShortText(input.openingName, 120),
    whiteAccuracy: clampAccuracy(input.whiteAccuracy),
    blackAccuracy: clampAccuracy(input.blackAccuracy),
    blunders: clampCount(input.blunders),
    mistakes: clampCount(input.mistakes),
    brilliants: clampCount(input.brilliants),
    turningPoints: sanitizeTurningPoints(input.turningPoints),
    result: sanitizeShortText(resultOverride ?? input.result, 32) ?? 'completed',
    locale,
  };
}

/**
 * Serializes a post-game summary payload for `WorkersAiCoachProvider.generate()`.
 */
export function encodeEdgeGameSummaryPrompt(
  input: GameReviewSummary | EdgeGameSummaryFacts,
  locale: Locale,
  resultOverride?: string,
): string {
  const payload = buildEdgeGameSummaryPayload(input, locale, resultOverride);
  return JSON.stringify({ kind: 'eloquest-post-game-summary', payload });
}

function parsePostGameSummaryPrompt(
  prompt: string,
  fallbackLocale: Locale,
): EdgeGameSummaryPayload | null {
  const trimmed = prompt.trim();
  if (!trimmed || !trimmed.startsWith('{') || RAW_FEN_RE.test(trimmed)) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (
      parsed.kind === 'eloquest-post-game-summary' &&
      parsed.payload &&
      typeof parsed.payload === 'object'
    ) {
      const p = parsed.payload as Partial<EdgeGameSummaryPayload>;
      if (
        typeof p.whiteAccuracy === 'number' &&
        typeof p.blackAccuracy === 'number'
      ) {
        return buildEdgeGameSummaryPayload(
          {
            openingName: typeof p.openingName === 'string' ? p.openingName : null,
            whiteAccuracy: p.whiteAccuracy,
            blackAccuracy: p.blackAccuracy,
            blunders: typeof p.blunders === 'number' ? p.blunders : 0,
            mistakes: typeof p.mistakes === 'number' ? p.mistakes : 0,
            brilliants: typeof p.brilliants === 'number' ? p.brilliants : 0,
            turningPoints: Array.isArray(p.turningPoints)
              ? (p.turningPoints as number[])
              : [],
            result: typeof p.result === 'string' ? p.result : 'completed',
          },
          p.locale === 'es' || p.locale === 'en' ? p.locale : fallbackLocale,
        );
      }
    }
    return null;
  } catch {
    return null;
  }
}

interface RawServerSummaryResponse {
  available?: boolean;
  summary?: string;
  text?: string;
  remainingToday?: number;
  reason?: string;
  error?: string;
  model?: string;
}

function sanitizeServerSummary(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned || RAW_FEN_RE.test(cleaned)) return null;
  return cleaned;
}

export class WorkersAiCoachProvider implements CoachLlmProvider {
  readonly id: CoachLlmTier = 'tier3-edge-ai';
  readonly label = 'Edge AI Post-Game Coach (Tier 3)';

  private enabled = false;
  private authenticated = false;
  private remainingToday: number | null = null;
  private serverUnavailable = false;
  private quotaDayUtc = getCurrentUtcDayKey();
  private quotaUpdatedAt: number | null = null;
  private readonly endpoint: string;
  private readonly defaultFetcher: typeof fetch | undefined;

  constructor(options: WorkersAiCoachProviderOptions = {}) {
    this.endpoint = options.endpoint ?? EDGE_COACH_SUMMARY_ENDPOINT;
    this.defaultFetcher = options.fetcher;
  }

  private rollQuotaDayIfNeeded(): void {
    const today = getCurrentUtcDayKey();
    if (today !== this.quotaDayUtc) {
      this.quotaDayUtc = today;
      this.remainingToday = null;
      this.quotaUpdatedAt = null;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(value: boolean): void {
    this.enabled = Boolean(value);
  }

  isAuthenticated(): boolean {
    return this.authenticated;
  }

  setAuthenticated(value: boolean): void {
    this.authenticated = Boolean(value);
    if (!this.authenticated) {
      this.remainingToday = null;
    }
  }

  getQuotaState(): EdgeCoachQuotaState {
    this.rollQuotaDayIfNeeded();
    return {
      remainingToday: this.remainingToday,
      exhausted: this.remainingToday !== null && this.remainingToday <= 0,
      serverUnavailable: this.serverUnavailable,
      dayUtc: this.quotaDayUtc,
      updatedAt: this.quotaUpdatedAt,
    };
  }

  resetQuotaState(): void {
    this.remainingToday = null;
    this.serverUnavailable = false;
    this.quotaDayUtc = getCurrentUtcDayKey();
    this.quotaUpdatedAt = null;
  }

  /**
   * True only when opted-in, user is signed in, server binding is available, and daily
   * quota has not been exhausted.
   */
  async isAvailable(): Promise<boolean> {
    this.rollQuotaDayIfNeeded();
    if (!this.enabled || !this.authenticated) return false;
    if (this.serverUnavailable) return false;
    if (this.remainingToday !== null && this.remainingToday <= 0) return false;
    return true;
  }

  /**
   * `CoachLlmProvider.generate` contract.
   * Strictly refuses per-move `MoveFacts` or bot banter prompts (returning `null` with zero
   * network calls) and only runs for structured post-game summary payloads.
   */
  async generate(
    prompt: string,
    opts: CoachLlmGenerateOptions,
  ): Promise<string | null> {
    if (!(await this.isAvailable())) return null;
    if (opts.signal?.aborted) return null;

    const payload = parsePostGameSummaryPrompt(prompt, opts.locale);
    if (!payload) {
      // Never call Cloudflare Workers AI per-move or on unstructured prompts.
      return null;
    }

    const res = await this.executeSummaryRequest(payload, opts.signal);
    return res.available ? res.summary : null;
  }

  /**
   * Requests a post-game summary respecting provider opt-in + auth gates.
   */
  async summarizeGame(
    summaryPayload: GameReviewSummary | EdgeGameSummaryFacts,
    locale: Locale,
    opts?: RequestEdgeSummaryOptions,
  ): Promise<EdgeGameSummaryResponse> {
    this.rollQuotaDayIfNeeded();
    if (!this.enabled) {
      return {
        available: false,
        summary: null,
        remainingToday: this.remainingToday ?? 0,
        reason: 'disabled',
      };
    }
    if (!this.authenticated) {
      return {
        available: false,
        summary: null,
        remainingToday: 0,
        reason: 'unauthenticated',
      };
    }

    const payload = buildEdgeGameSummaryPayload(
      summaryPayload,
      locale,
      opts?.result,
    );
    return this.executeSummaryRequest(payload, opts?.signal, opts?.fetcher);
  }

  /**
   * Executes the strictly capped `POST /api/coach/summary` call and updates tracked quota.
   * Never throws on network, auth, rate-limit (429), or unavailable binding responses.
   */
  async executeSummaryRequest(
    payload: EdgeGameSummaryPayload,
    signal?: AbortSignal,
    fetcherOverride?: typeof fetch,
  ): Promise<EdgeGameSummaryResponse> {
    this.rollQuotaDayIfNeeded();

    if (signal?.aborted) {
      return {
        available: false,
        summary: null,
        remainingToday: this.remainingToday ?? 0,
        reason: 'aborted',
      };
    }

    if (this.serverUnavailable) {
      return {
        available: false,
        summary: null,
        remainingToday: 0,
        reason: 'ai_binding_not_configured',
      };
    }

    if (this.remainingToday !== null && this.remainingToday <= 0) {
      return {
        available: false,
        summary: null,
        remainingToday: 0,
        reason: 'quota_exceeded',
      };
    }

    const fetcher = fetcherOverride ?? this.defaultFetcher ?? globalThis.fetch;
    if (typeof fetcher !== 'function') {
      return {
        available: false,
        summary: null,
        remainingToday: this.remainingToday ?? 0,
        reason: 'network_error',
      };
    }

    try {
      const response = await fetcher(this.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      });

      const contentType = response.headers.get('content-type') ?? '';
      let data: RawServerSummaryResponse | null = null;
      if (contentType.includes('application/json')) {
        try {
          data = (await response.json()) as RawServerSummaryResponse;
        } catch {
          data = null;
        }
      }

      const now = Date.now();
      const parsedRemaining =
        typeof data?.remainingToday === 'number' &&
        Number.isFinite(data.remainingToday)
          ? Math.max(0, Math.floor(data.remainingToday))
          : null;

      if (response.status === 401 || response.status === 403) {
        return {
          available: false,
          summary: null,
          remainingToday: 0,
          reason: data?.reason ?? 'unauthenticated',
        };
      }

      if (response.status === 429) {
        this.remainingToday = parsedRemaining ?? 0;
        this.quotaUpdatedAt = now;
        return {
          available: false,
          summary: null,
          remainingToday: this.remainingToday,
          reason: data?.reason ?? 'quota_exceeded',
        };
      }

      if (!response.ok || !data) {
        return {
          available: false,
          summary: null,
          remainingToday: parsedRemaining ?? this.remainingToday ?? 0,
          reason: data?.reason ?? data?.error ?? 'network_error',
        };
      }

      if (parsedRemaining !== null) {
        this.remainingToday = parsedRemaining;
        this.quotaUpdatedAt = now;
      }

      if (data.available === false) {
        if (data.reason === 'ai_binding_not_configured') {
          this.serverUnavailable = true;
        }
        return {
          available: false,
          summary: null,
          remainingToday: parsedRemaining ?? this.remainingToday ?? 0,
          reason: data.reason ?? 'ai_binding_not_configured',
        };
      }

      const text = sanitizeServerSummary(data.summary ?? data.text);
      if (!text) {
        return {
          available: false,
          summary: null,
          remainingToday: parsedRemaining ?? this.remainingToday ?? 0,
          reason: 'invalid_payload',
        };
      }

      return {
        available: true,
        summary: text,
        remainingToday: parsedRemaining ?? this.remainingToday ?? 0,
        model: typeof data.model === 'string' ? data.model : undefined,
      };
    } catch (err) {
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') ||
        Boolean(signal?.aborted);
      return {
        available: false,
        summary: null,
        remainingToday: this.remainingToday ?? 0,
        reason: isAbort ? 'aborted' : 'network_error',
      };
    }
  }
}

export const workersAiCoachProvider = new WorkersAiCoachProvider();

/**
 * Direct opt-in helper to request a strictly capped post-game summary from
 * `POST /api/coach/summary` using structured `GameReviewSummary` facts only.
 */
export function requestEdgeGameSummary(
  summaryPayload: GameReviewSummary | EdgeGameSummaryFacts,
  locale: Locale,
  signal?: AbortSignal,
  opts?: { result?: string; fetcher?: typeof fetch },
): Promise<EdgeGameSummaryResponse> {
  const payload = buildEdgeGameSummaryPayload(
    summaryPayload,
    locale,
    opts?.result,
  );
  return workersAiCoachProvider.executeSummaryRequest(
    payload,
    signal,
    opts?.fetcher,
  );
}
