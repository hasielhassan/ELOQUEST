/**
 * Tiered AI Coach & Bot Banter orchestration with strict anti-hallucination validation.
 *
 * Architecture:
 * - Tier 0 (`tier0-deterministic`): Pure deterministic `MoveNarrator` / curated bot lines.
 *   Always available, instantaneous, 100% grounded, zero network/model cost.
 * - Tier 1 (`tier1-browser-ai`): Browser built-in Prompt API (`globalThis.LanguageModel`).
 *   Zero-download on-device LLM rewrite when supported by Chrome/Edge.
 * - Tier 2 (`tier2-local-webgpu`) & Tier 3 (`tier3-edge-ai`): Pluggable via `registerProvider()`
 *   in Stage P3 without modifying any call site.
 *
 * Grounding invariant:
 * - Prompts NEVER contain raw FEN strings (only structured `MoveFacts`).
 * - Every LLM-generated response is verified by `validateCoachOutputAgainstFacts()` before
 *   reaching the UI; any hallucinated square, invented SAN move, excessive length, or timeout
 *   triggers an instantaneous fallback to Tier 0.
 */

import { pickBotDialogue } from '../../data/bots/historicalBots';
import type { BotDialogueEvent, BotProfile } from '../../data/bots/types';
import type { Locale } from '../storage/types';
import type { ChessPieceType, MotifDetail, MoveFacts } from '../training/ChessFactExtractor';
import { narrateMoveFacts } from '../training/CoachAdvisor';

export type CoachLlmTier =
  | 'tier0-deterministic'
  | 'tier1-browser-ai'
  | 'tier2-local-webgpu'
  | 'tier3-edge-ai';

export interface CoachLlmGenerateOptions {
  maxTokens?: number;
  signal?: AbortSignal;
  locale: Locale;
}

export interface CoachLlmProvider {
  id: CoachLlmTier;
  label: string;
  isAvailable(): Promise<boolean>;
  generate(prompt: string, opts: CoachLlmGenerateOptions): Promise<string | null>;
}

export interface CoachValidationResult {
  valid: boolean;
  reason?: string;
}

export interface CoachExplanationResult {
  text: string;
  tierUsed: CoachLlmTier;
  validated: boolean;
}

export interface CoachExplanationOptions {
  preferredTier?: CoachLlmTier;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BotBanterOptions extends CoachExplanationOptions {
  rng?: () => number;
}

export interface TierAvailabilityStatus {
  id: CoachLlmTier;
  label: string;
  available: boolean;
}

/** Strict default ceiling so on-device AI never stalls move feedback. */
export const DEFAULT_COACH_LLM_TIMEOUT_MS = 2500;
export const MAX_COACH_OUTPUT_CHARS = 360;
export const MAX_BANTER_OUTPUT_CHARS = 220;

const TIER_PRIORITY: readonly CoachLlmTier[] = [
  'tier1-browser-ai',
  'tier2-local-webgpu',
  'tier3-edge-ai',
];

const PIECE_LABELS: Record<Locale, Record<ChessPieceType, string>> = {
  en: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' },
  es: { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' },
};

// Matches standalone algebraic board coordinates like `e4`, `h7`, `a1`.
const SQUARE_TOKEN_RE = /\b[a-h][1-8]\b/g;

// Matches SAN move tokens: castling, piece moves, pawn captures, pawn promotions, and pawn checks.
// Uses negative alphanumeric lookbehind/lookahead so trailing `+` / `#` is captured intact.
const SAN_TOKEN_RE =
  /(?<![A-Za-z0-9_])(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8]=[QRBN][+#]?|[a-h][1-8][+#])(?![A-Za-z0-9_])/g;

// Detects accidental raw FEN board strings (8 slash-separated ranks).
const RAW_FEN_RE = /(?:[pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+/;

const SQUARE_EXTRACT_RE = /[a-h][1-8]/g;

interface BrowserLanguageModelSession {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?: () => void;
}

interface BrowserLanguageModelApi {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create?: (options?: {
    temperature?: number;
    topK?: number;
    systemPrompt?: string;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    signal?: AbortSignal;
  }) => Promise<BrowserLanguageModelSession>;
}

function getBrowserLanguageModelApi(): BrowserLanguageModelApi | null {
  try {
    const g = globalThis as Record<string, unknown>;
    const direct = g['LanguageModel'];
    if (direct && typeof direct === 'object') {
      return direct as BrowserLanguageModelApi;
    }
    const legacyAi = g['ai'];
    if (legacyAi && typeof legacyAi === 'object') {
      const legacyLm = (legacyAi as Record<string, unknown>)['languageModel'];
      if (legacyLm && typeof legacyLm === 'object') {
        return legacyLm as BrowserLanguageModelApi;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function formatEvalDelta(cpDelta: number): string {
  const pawns = (cpDelta / 100).toFixed(2);
  return cpDelta >= 0 ? `+${pawns}` : pawns;
}

function formatMotifSummary(details: MotifDetail[], source: 'played' | 'missed'): string {
  const matching = details.filter((d) => d.source === source);
  if (matching.length === 0) return 'none';
  return matching
    .map((d) => {
      const fromPart = d.attackerSquare ? `@${d.attackerSquare}` : '';
      const targetsPart =
        d.targetSquares.length > 0 ? `->[${d.targetSquares.join(',')}]` : '';
      return `${d.motif}${fromPart}${targetsPart}`;
    })
    .join('; ');
}

function addSanVariants(set: Set<string>, san: string | null | undefined): void {
  if (!san) return;
  const trimmed = san.trim();
  if (!trimmed) return;
  set.add(trimmed);
  // If the real move is check/mate (e.g. `Nxc7+`), referring to it without `+`/`#` (`Nxc7`)
  // in prose is still truthful. Never expand the opposite direction (plain move -> invented check).
  const stripped = trimmed.replace(/[+#]+$/, '');
  if (stripped && stripped !== trimmed) {
    set.add(stripped);
  }
}

function extractSquaresFromString(set: Set<string>, value: string | null | undefined): void {
  if (!value) return;
  const matches = value.match(SQUARE_EXTRACT_RE);
  if (!matches) return;
  for (const sq of matches) {
    set.add(sq.toLowerCase());
  }
}

function addUciSquares(set: Set<string>, uci: string | null | undefined): void {
  if (!uci) return;
  const clean = uci.trim().toLowerCase();
  if (clean.length >= 4) {
    const from = clean.slice(0, 2);
    const to = clean.slice(2, 4);
    if (/^[a-h][1-8]$/.test(from)) set.add(from);
    if (/^[a-h][1-8]$/.test(to)) set.add(to);
  }
}

function buildFactWhitelists(facts: MoveFacts): {
  allowedSquares: Set<string>;
  allowedSans: Set<string>;
} {
  const allowedSquares = new Set<string>();
  const allowedSans = new Set<string>();

  addUciSquares(allowedSquares, facts.playedUci);
  addUciSquares(allowedSquares, facts.bestUci);
  if (/^[a-h][1-8]$/.test(facts.fromSquare)) {
    allowedSquares.add(facts.fromSquare.toLowerCase());
  }
  if (/^[a-h][1-8]$/.test(facts.toSquare)) {
    allowedSquares.add(facts.toSquare.toLowerCase());
  }

  for (const uci of facts.pvUci) {
    addUciSquares(allowedSquares, uci);
  }

  addSanVariants(allowedSans, facts.playedSan);
  addSanVariants(allowedSans, facts.bestSan);
  extractSquaresFromString(allowedSquares, facts.playedSan);
  extractSquaresFromString(allowedSquares, facts.bestSan);

  for (const san of facts.pvSan) {
    addSanVariants(allowedSans, san);
    extractSquaresFromString(allowedSquares, san);
  }

  for (const detail of facts.motifDetails) {
    if (detail.attackerSquare && /^[a-h][1-8]$/.test(detail.attackerSquare)) {
      allowedSquares.add(detail.attackerSquare.toLowerCase());
    }
    for (const sq of detail.targetSquares) {
      if (/^[a-h][1-8]$/.test(sq)) {
        allowedSquares.add(sq.toLowerCase());
      }
    }
  }

  for (const sq of facts.hangingEnemySquares) {
    if (/^[a-h][1-8]$/.test(sq)) allowedSquares.add(sq.toLowerCase());
  }
  for (const sq of facts.hangingOwnSquares) {
    if (/^[a-h][1-8]$/.test(sq)) allowedSquares.add(sq.toLowerCase());
  }

  // Ground rook castling squares when castling occurred
  if (facts.castling === 'kingside') {
    const rank = facts.moverColor === 'w' ? '1' : '8';
    allowedSquares.add(`e${rank}`);
    allowedSquares.add(`g${rank}`);
    allowedSquares.add(`f${rank}`);
    allowedSquares.add(`h${rank}`);
  } else if (facts.castling === 'queenside') {
    const rank = facts.moverColor === 'w' ? '1' : '8';
    allowedSquares.add(`e${rank}`);
    allowedSquares.add(`c${rank}`);
    allowedSquares.add(`d${rank}`);
    allowedSquares.add(`a${rank}`);
  }

  return { allowedSquares, allowedSans };
}

/**
 * Builds a structured, FEN-free coaching prompt strictly from deterministic `MoveFacts`.
 */
export function buildMoveCoachPrompt(facts: MoveFacts, locale: Locale): string {
  const es = locale === 'es';
  const pieceName = PIECE_LABELS[locale][facts.pieceMoved];
  const capturedName = facts.capturedPiece
    ? PIECE_LABELS[locale][facts.capturedPiece]
    : 'none';
  const sideLabel =
    facts.moverColor === 'w' ? (es ? 'Blancas' : 'White') : es ? 'Negras' : 'Black';
  const shortPv = facts.pvSan.slice(0, 4).join(' ') || 'none';
  const playedMotifs = formatMotifSummary(facts.motifDetails, 'played');
  const missedMotifs = formatMotifSummary(facts.motifDetails, 'missed');
  const hangingOwn = facts.hangingOwnSquares.join(', ') || 'none';
  const hangingEnemy = facts.hangingEnemySquares.join(', ') || 'none';

  const instructions = es
    ? [
        'Eres Coach Nova de ELOQUEST. Redacta una explicación breve en español (1 o 2 frases, máximo 260 caracteres).',
        'Reglas estrictas: usa SOLO jugadas y casillas que aparezcan abajo. Nunca inventes jugadas, casillas ni variantes. No uses rayas largas (—).',
      ].join(' ')
    : [
        'You are Coach Nova in ELOQUEST. Write a concise chess coaching explanation in English (1-2 sentences, max 260 characters).',
        'Strict rules: mention ONLY moves and squares listed in MoveFacts below. Never invent squares, moves, or lines. Avoid em dashes.',
      ].join(' ');

  const factLines = [
    `Side: ${sideLabel}`,
    `Phase: ${facts.gamePhase}`,
    `Quality: ${facts.quality}`,
    `Played: ${facts.playedSan} (${facts.fromSquare}->${facts.toSquare}, piece=${pieceName}, captured=${capturedName})`,
    `Flags: check=${facts.isCheck}, checkmate=${facts.isCheckmate}, sacrifice=${facts.isSacrifice}, castling=${facts.castling ?? 'none'}, promotion=${facts.promotion ?? 'none'}`,
    `Best: ${facts.bestSan ?? 'none'}`,
    `ShortPV: ${shortPv}`,
    `EvalDeltaPawns: ${formatEvalDelta(facts.cpDeltaForMover)}`,
    `Opening: ${facts.openingName ?? 'none'}`,
    `PlayedMotifs: ${playedMotifs}`,
    `MissedMotifs: ${missedMotifs}`,
    `HangingOwn: ${hangingOwn}`,
    `HangingEnemy: ${hangingEnemy}`,
  ];

  return `${instructions}\n\nMoveFacts:\n${factLines.join('\n')}`;
}

/**
 * Builds a FEN-free persona banter prompt for historical or seasonal AI bots.
 */
export function buildBotBanterPrompt(
  bot: BotProfile,
  facts: MoveFacts | null,
  event: BotDialogueEvent,
  locale: Locale,
): string {
  const es = locale === 'es';
  const localizedCopy = bot.copy[locale] ?? bot.copy.en;
  const samplePool: Record<BotDialogueEvent, string[]> = {
    opening: localizedCopy.openingLines,
    blunder: localizedCopy.blunderLines,
    brilliant: localizedCopy.brilliantLines,
    win: localizedCopy.winLines,
    loss: localizedCopy.lossLines,
  };
  const exampleLine = samplePool[event]?.[0] ?? localizedCopy.tagline;

  const instructions = es
    ? `Responde en personaje como ${bot.name} (${bot.era}) en español. Máximo 1 frase corta (<=160 caracteres), tono respetuoso y deportivo, sin rayas largas (—). No inventes jugadas ni casillas.`
    : `Reply in character as ${bot.name} (${bot.era}) in English. Max 1 short sentence (<=160 characters), sportsmanlike tone, no em dashes. Never invent chess moves or squares.`;

  const personaLines = [
    `Persona: ${bot.name}`,
    `StyleTagline: ${localizedCopy.tagline}`,
    `Event: ${event}`,
    `ToneExample: ${exampleLine}`,
  ];

  if (facts) {
    personaLines.push(
      `Played: ${facts.playedSan} (${facts.fromSquare}->${facts.toSquare})`,
      `Quality: ${facts.quality}`,
      `Best: ${facts.bestSan ?? 'none'}`,
      `Motifs: ${facts.motifs.join(', ') || 'none'}`,
    );
  } else {
    personaLines.push('MoveFacts: none (do not mention any chess coordinates or move notation)');
  }

  return `${instructions}\n\nContext:\n${personaLines.join('\n')}`;
}

/**
 * Strict anti-hallucination validator: rejects empty, oversized, raw-FEN, or ungrounded prose
 * that references any chess square or SAN move absent from `MoveFacts`.
 */
export function validateCoachOutputAgainstFacts(
  text: string,
  facts: MoveFacts,
  maxChars: number = MAX_COACH_OUTPUT_CHARS,
): CoachValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { valid: false, reason: 'empty' };
  }
  if (trimmed.length > maxChars) {
    return { valid: false, reason: 'too_long' };
  }
  if (RAW_FEN_RE.test(trimmed)) {
    return { valid: false, reason: 'raw_fen_leak' };
  }

  const { allowedSquares, allowedSans } = buildFactWhitelists(facts);

  // 1. Validate every SAN move token mentioned in prose
  const sanMatches = trimmed.match(SAN_TOKEN_RE) ?? [];
  for (const token of sanMatches) {
    if (!allowedSans.has(token)) {
      return { valid: false, reason: `ungrounded_san:${token}` };
    }
  }

  // 2. Validate every standalone square coordinate mentioned in prose
  const squareMatches = trimmed.match(SQUARE_TOKEN_RE) ?? [];
  for (const sq of squareMatches) {
    const normalized = sq.toLowerCase();
    if (!allowedSquares.has(normalized)) {
      return { valid: false, reason: `ungrounded_square:${normalized}` };
    }
  }

  return { valid: true };
}

function validateBanterWithoutFacts(text: string): CoachValidationResult {
  const trimmed = text.trim();
  if (!trimmed) return { valid: false, reason: 'empty' };
  if (trimmed.length > MAX_BANTER_OUTPUT_CHARS) {
    return { valid: false, reason: 'too_long' };
  }
  if (RAW_FEN_RE.test(trimmed)) {
    return { valid: false, reason: 'raw_fen_leak' };
  }
  const sanMatch = trimmed.match(SAN_TOKEN_RE);
  if (sanMatch && sanMatch.length > 0) {
    return { valid: false, reason: `ungrounded_san:${sanMatch[0]}` };
  }
  const sqMatch = trimmed.match(SQUARE_TOKEN_RE);
  if (sqMatch && sqMatch.length > 0) {
    return { valid: false, reason: `ungrounded_square:${sqMatch[0]}` };
  }
  return { valid: true };
}

function sanitizeOutputText(raw: string): string {
  return raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^["'“”«»]+|["'“”«»]+$/g, '')
    .trim();
}

/**
 * Tier 1 adapter for the Browser Built-in AI Prompt API (`globalThis.LanguageModel`).
 * Safely no-ops in browsers/runtimes where the API is unavailable (Firefox, Safari, Node).
 */
export class BrowserPromptApiProvider implements CoachLlmProvider {
  readonly id: CoachLlmTier = 'tier1-browser-ai';
  readonly label = 'Browser Built-in AI (Prompt API)';

  async isAvailable(): Promise<boolean> {
    const api = getBrowserLanguageModelApi();
    if (!api || typeof api.create !== 'function') {
      return false;
    }

    try {
      if (typeof api.availability === 'function') {
        const status = await api.availability();
        return status === 'available' || status === 'readily';
      }
      if (typeof api.capabilities === 'function') {
        const caps = await api.capabilities();
        return caps?.available === 'readily' || caps?.available === 'available';
      }
      return false;
    } catch {
      return false;
    }
  }

  async generate(prompt: string, opts: CoachLlmGenerateOptions): Promise<string | null> {
    const api = getBrowserLanguageModelApi();
    if (!api || typeof api.create !== 'function') {
      return null;
    }
    if (opts.signal?.aborted) {
      return null;
    }

    let session: BrowserLanguageModelSession | null = null;
    try {
      const systemPrompt =
        opts.locale === 'es'
          ? 'Eres un entrenador de ajedrez preciso y conciso. Nunca inventes jugadas ni casillas.'
          : 'You are a precise, concise chess coach. Never invent moves or board squares.';

      session = await api.create({
        temperature: 0.25,
        topK: 3,
        systemPrompt,
        signal: opts.signal,
      });

      if (!session || typeof session.prompt !== 'function') {
        return null;
      }
      if (opts.signal?.aborted) {
        return null;
      }

      const raw = await session.prompt(prompt, { signal: opts.signal });
      if (typeof raw !== 'string') return null;
      const cleaned = sanitizeOutputText(raw);
      return cleaned.length > 0 ? cleaned : null;
    } catch {
      return null;
    } finally {
      try {
        session?.destroy?.();
      } catch {
        // Ignore session teardown errors
      }
    }
  }
}

async function runWithTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<T | null> {
  if (externalSignal?.aborted) return null;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, Math.max(10, timeoutMs));
  });

  try {
    return await Promise.race([
      work(controller.signal).catch(() => null),
      timeoutPromise,
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Extensible multi-tier AI Coach service with pluggable providers and guaranteed Tier 0 fallback.
 */
export class CoachLlmService {
  private readonly providers = new Map<CoachLlmTier, CoachLlmProvider>();

  constructor(initialProviders?: readonly CoachLlmProvider[]) {
    const defaults = initialProviders ?? [new BrowserPromptApiProvider()];
    for (const provider of defaults) {
      this.registerProvider(provider);
    }
  }

  /** Registers or replaces an LLM provider for a given tier (Tier 1, Tier 2 WebGPU, Tier 3 Edge). */
  registerProvider(provider: CoachLlmProvider): void {
    if (provider.id === 'tier0-deterministic') {
      return;
    }
    this.providers.set(provider.id, provider);
  }

  /** Removes a previously registered provider by tier ID. */
  unregisterProvider(id: CoachLlmTier): void {
    this.providers.delete(id);
  }

  /** Lists all known tiers and probes whether each is currently available in this runtime. */
  async probeAvailableTiers(): Promise<TierAvailabilityStatus[]> {
    const statuses: TierAvailabilityStatus[] = [
      {
        id: 'tier0-deterministic',
        label: 'Deterministic MoveNarrator (Tier 0)',
        available: true,
      },
    ];

    for (const tier of TIER_PRIORITY) {
      const provider = this.providers.get(tier);
      if (!provider) continue;
      let available = false;
      try {
        available = await provider.isAvailable();
      } catch {
        available = false;
      }
      statuses.push({
        id: provider.id,
        label: provider.label,
        available,
      });
    }

    return statuses;
  }

  private resolveCandidateProviders(preferredTier?: CoachLlmTier): CoachLlmProvider[] {
    if (preferredTier === 'tier0-deterministic') {
      return [];
    }
    if (preferredTier) {
      const specific = this.providers.get(preferredTier);
      return specific ? [specific] : [];
    }

    const ordered: CoachLlmProvider[] = [];
    for (const tier of TIER_PRIORITY) {
      const provider = this.providers.get(tier);
      if (provider) ordered.push(provider);
    }
    return ordered;
  }

  /**
   * Produces a verified move explanation, attempting available LLM tiers with strict timeout
   * and anti-hallucination validation before falling back instantaneously to Tier 0.
   */
  async explainMoveWithCoach(
    facts: MoveFacts,
    locale: Locale,
    opts: CoachExplanationOptions = {},
  ): Promise<CoachExplanationResult> {
    const fallbackText = narrateMoveFacts(facts, locale);
    const candidates = this.resolveCandidateProviders(opts.preferredTier);
    const timeoutMs = opts.timeoutMs ?? DEFAULT_COACH_LLM_TIMEOUT_MS;
    const prompt = buildMoveCoachPrompt(facts, locale);

    for (const provider of candidates) {
      let available = false;
      try {
        available = await provider.isAvailable();
      } catch {
        available = false;
      }
      if (!available) continue;

      const raw = await runWithTimeout(
        (signal) =>
          provider.generate(prompt, {
            maxTokens: opts.maxTokens ?? 120,
            signal,
            locale,
          }),
        timeoutMs,
        opts.signal,
      );

      if (!raw) continue;
      const cleaned = sanitizeOutputText(raw);
      const check = validateCoachOutputAgainstFacts(cleaned, facts);
      if (check.valid) {
        return {
          text: cleaned,
          tierUsed: provider.id,
          validated: true,
        };
      }
    }

    return {
      text: fallbackText,
      tierUsed: 'tier0-deterministic',
      validated: true,
    };
  }

  /**
   * Produces in-character bot banter, validated against `MoveFacts` (or zero-coordinate rules
   * when no move facts exist) with instant fallback to the bot's curated bilingual lines.
   */
  async generateBotBanterWithCoach(
    bot: BotProfile,
    facts: MoveFacts | null,
    event: BotDialogueEvent,
    locale: Locale,
    opts: BotBanterOptions = {},
  ): Promise<CoachExplanationResult> {
    const fallbackText = pickBotDialogue(bot, event, locale, opts.rng);
    const candidates = this.resolveCandidateProviders(opts.preferredTier);
    const timeoutMs = opts.timeoutMs ?? DEFAULT_COACH_LLM_TIMEOUT_MS;
    const prompt = buildBotBanterPrompt(bot, facts, event, locale);

    for (const provider of candidates) {
      let available = false;
      try {
        available = await provider.isAvailable();
      } catch {
        available = false;
      }
      if (!available) continue;

      const raw = await runWithTimeout(
        (signal) =>
          provider.generate(prompt, {
            maxTokens: opts.maxTokens ?? 72,
            signal,
            locale,
          }),
        timeoutMs,
        opts.signal,
      );

      if (!raw) continue;
      const cleaned = sanitizeOutputText(raw);
      const check = facts
        ? validateCoachOutputAgainstFacts(cleaned, facts, MAX_BANTER_OUTPUT_CHARS)
        : validateBanterWithoutFacts(cleaned);

      if (check.valid) {
        return {
          text: cleaned,
          tierUsed: provider.id,
          validated: true,
        };
      }
    }

    return {
      text: fallbackText,
      tierUsed: 'tier0-deterministic',
      validated: true,
    };
  }
}

export const coachLlmService = new CoachLlmService();

export function registerProvider(provider: CoachLlmProvider): void {
  coachLlmService.registerProvider(provider);
}

export function explainMoveWithCoach(
  facts: MoveFacts,
  locale: Locale,
  opts?: CoachExplanationOptions,
): Promise<CoachExplanationResult> {
  return coachLlmService.explainMoveWithCoach(facts, locale, opts);
}

export function generateBotBanterWithCoach(
  bot: BotProfile,
  facts: MoveFacts | null,
  event: BotDialogueEvent,
  locale: Locale,
  opts?: BotBanterOptions,
): Promise<CoachExplanationResult> {
  return coachLlmService.generateBotBanterWithCoach(bot, facts, event, locale, opts);
}

export function probeAvailableTiers(): Promise<TierAvailabilityStatus[]> {
  return coachLlmService.probeAvailableTiers();
}
