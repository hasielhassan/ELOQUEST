import type { Locale } from '../../core/storage/types';

/**
 * Competitive tiers grouping bots by playing strength and persona style.
 */
export type BotTier = 'salon' | 'club' | 'strategist' | 'master';

/**
 * Semantic accent token key mapped to design-system CSS variables.
 */
export type BotAccentToken = 'forest' | 'gold' | 'coral';

/**
 * Trigger events for in-game personality dialogue lines.
 */
export type BotDialogueEvent =
  | 'opening'
  | 'blunder'
  | 'brilliant'
  | 'win'
  | 'loss';

/**
 * Personality sliders in [-1, +1] that bias Stockfish MultiPV move selection.
 */
export interface BotTraits {
  /** -1 = cautious/defensive, +1 = relentless king-hunt & initiative. */
  aggression: number;
  /** -1 = simple/quiet, +1 = sharp sacrifices & forcing tactics. */
  tacticalSharpness: number;
  /** -1 = avoids trades to keep tension, +1 = eager to simplify/trade down. */
  exchangeAppetite: number;
  /** -1 = chaotic/improv, +1 = harmonious development & central control. */
  positionalControl: number;
  /** -1 = impatient in endgames, +1 = technical king/pawn precision. */
  endgamePrecision: number;
  /** -1 = draw-tolerant, +1 = avoids equality/repetitions, fights to win. */
  contempt: number;
}

/**
 * Human-like thinking cadence per move context (milliseconds).
 */
export interface BotTimingProfile {
  book: number;
  recapture: number;
  normal: number;
  complex: number;
}

/**
 * Quantitative strength and style calibration for the personality engine.
 */
export interface BotStyleProfile {
  /** Stockfish search depth (clamped 6..10). */
  searchDepth: number;
  /** Candidate lines evaluated per move (clamped 4..10). */
  multiPV: number;
  /** Target average centipawn loss used to calibrate move accuracy. */
  targetAcpl: number;
  /** Hard ceiling on centipawn loss allowed even on an occasional blunder roll. */
  maxBlunderCp: number;
  /** Probability [0..1] of opening the wider inaccuracy/blunder window. */
  blunderRate: number;
  /** Softmax temperature (> 0) controlling stylistic variety vs deterministic play. */
  softmaxTemp: number;
  traits: BotTraits;
  timingMs: BotTimingProfile;
}

/**
 * Localized narrative biography and situational voice lines for a bot.
 */
export interface BotLocaleCopy {
  tagline: string;
  bio: string;
  openingLines: string[];
  blunderLines: string[];
  brilliantLines: string[];
  winLines: string[];
  lossLines: string[];
}

/**
 * Optional availability window for seasonal or event-limited bot packs.
 */
export interface BotActiveWindow {
  fromIso: string;
  toIso: string;
}

/**
 * Complete definition of an AI personality opponent.
 */
export interface BotProfile {
  id: string;
  packId: string;
  name: string;
  era: string;
  estimatedElo: number;
  eloRange: readonly [number, number];
  tier: BotTier;
  initials: string;
  accentToken: BotAccentToken;
  avatarUrl?: string;
  openingBookId: string;
  supportsBlindfold?: boolean;
  activeWindow?: BotActiveWindow;
  style: BotStyleProfile;
  copy: Record<Locale, BotLocaleCopy>;
}

/**
 * Display metadata for a bot tier tab or section header.
 */
export interface BotTierMeta {
  id: BotTier;
  eloRange: readonly [number, number];
  accentToken: BotAccentToken;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
}

/**
 * Metadata manifest for a pluggable bot pack (core or seasonal).
 */
export interface BotPackManifest {
  id: string;
  version: string;
  name: Record<Locale, string>;
  description: Record<Locale, string>;
  accentToken: BotAccentToken;
  activeWindow?: BotActiveWindow;
  botCount: number;
}

/**
 * Self-contained bot pack plugin consumed by the bot registry.
 */
export interface BotPackDefinition {
  manifest: BotPackManifest;
  bots: readonly BotProfile[];
}
