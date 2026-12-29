/**
 * Framework-agnostic domain types for ELOQUEST.
 */

export type Locale = 'en' | 'es';
export type AppTheme = 'light' | 'dark' | 'system';
export type BoardThemeId = 'forest' | 'walnut' | 'slate' | 'obsidian';
export type VoiceVerbosity = 'off' | 'moves' | 'coach' | 'blindfold';
export type PieceColor = 'w' | 'b';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type AppRoute = 'home' | 'learn' | 'arena' | 'profile';
export type MethodologyId = 'tactical' | 'traps' | 'positional' | 'woodpecker';

export type MoveQuality =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface MoveClassification {
  quality: MoveQuality;
  symbol: string;
  color: string;
  accuracy: number;
  cpLoss: number;
  winPctLoss: number;
}

export interface EngineScore {
  type: 'cp' | 'mate';
  /** Centipawns (positive = White advantage) or moves to mate (positive = White mates). */
  value: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  pv: string[];
  nodes?: number;
}

export interface EngineAnalysisResult {
  fen: string;
  bestMove: string | null;
  ponder: string | null;
  depth: number;
  lines: EngineLine[];
}

export interface BoardArrow {
  from: string;
  to: string;
  color?: string;
}

export interface SquareBadge {
  square: string;
  symbol: string;
  color: string;
}

export interface Methodology {
  id: MethodologyId;
  name: Record<Locale, string>;
  tagline: Record<Locale, string>;
  inspiredBy: string;
  description: Record<Locale, string>;
  focus: Record<Locale, string[]>;
  accentColor: string;
}

export interface Puzzle {
  id: string;
  title: Record<Locale, string>;
  theme: Record<Locale, string>;
  elo: number;
  methodology: MethodologyId;
  fen: string;
  /** UCI moves alternating player -> opponent -> player ... */
  moves: string[];
  hint: Record<Locale, string>;
  coachIntro: Record<Locale, string>;
  coachSuccess: Record<Locale, string>;
}

export type ExperienceLevel = 'new' | 'beginner' | 'intermediate' | 'club';

export interface DiagnosticTest {
  id: string;
  /** Calibrated Glicko-2 puzzle rating (600–2150 puzzle-rating scale). */
  rating: number;
  /** Uncertainty of the puzzle's own rating (typically 60–80). */
  rd: number;
  /** Reference median solve time in seconds for telemetry weighting. */
  medianTimeSec: number;
  /** Short motif/theme tag used for diversity weighting & post-puzzle reveal. */
  motif: string;
  /** Skill domain updated on the player's radar. */
  skill: keyof PlayerSkills;
  levelLabel: Record<Locale, string>;
  /** Revealed AFTER the puzzle completes so the prompt stays blind. */
  title: Record<Locale, string>;
  /** Post-move coaching explanation shown after solve/fail. */
  explanation: Record<Locale, string>;
  fen: string;
  /** UCI moves alternating player -> opponent -> player ... */
  solution: string[];
}

export interface RoadmapNode {
  id: string;
  title: Record<Locale, string>;
  subtitle: Record<Locale, string>;
  xp: number;
  puzzleIds: string[];
  methodology: MethodologyId;
  estimatedMinutes: number;
}

export interface SrsCard {
  itemId: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: number; // epoch ms
  lastReviewedAt: number;
  lapses: number;
}

export interface PlayerSkills {
  tactics: number;
  openings: number;
  endgames: number;
  vision: number;
  precision: number;
}

export interface DailyMissions {
  dateKey: string; // YYYY-MM-DD
  puzzlesSolved: number;
  lessonDone: boolean;
  aiGamePlayed: boolean;
}

export interface AnalyzedMoveRecord {
  ply: number;
  san: string;
  uci: string;
  fenAfter: string;
  evalWhiteCp: number; // clamped centipawns for graph
  scoreDisplay: string;
  classification?: MoveClassification;
  bestMoveUci?: string;
}

export interface GameRecord {
  id: string;
  playedAt: number;
  mode: 'stockfish' | 'friend' | 'online';
  playerColor: PieceColor;
  opponentName: string;
  opponentElo: number;
  timeControlLabel: string;
  result: 'win' | 'loss' | 'draw';
  termination: string;
  accuracy: number;
  eloDelta: number;
  pgn: string;
  finalFen: string;
  movesCount: number;
  moveAnalyses?: AnalyzedMoveRecord[];
}

export interface UserState {
  version: number;
  onboarded: boolean;
  name: string;
  locale: Locale;
  appTheme: AppTheme;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  showCoordinates: boolean;
  /** Whether client-side premoves are enabled during live/bot matches (default true). */
  premoveEnabled?: boolean;
  /** Layer A voice coaching verbosity level (default 'off'). */
  voiceVerbosity?: 'off' | 'moves' | 'coach' | 'blindfold';
  /** Speech synthesis rate multiplier clamped to 0.75..1.5 (default 1.0). */
  voiceRate?: number;
  /** Visual blindfold board mode hiding piece glyphs while preserving coordinates & ARIA (default false). */
  blindfoldMode?: boolean;
  /** Last selected historical personality bot ID (default 'marie-antoinette'). */
  selectedBotId?: string;
  /** Whether Tier 1 Browser AI prose polish is enabled for Coach Nova and bot banter (default true). */
  coachLlmEnabled?: boolean;
  /** Whether opt-in Maia-2 INT8 local human move prior is enabled for 1000-2000 Elo bots (default false). */
  maiaPriorEnabled?: boolean;
  /** Whether opt-in Tier 2 local WebGPU mini-LLM coaching is enabled (default false). */
  webGpuLlmEnabled?: boolean;
  /** Whether opt-in Kokoro-82M neural TTS voice is enabled (default false). */
  kokoroTtsEnabled?: boolean;
  /** Whether opt-in Tier 3 Workers AI post-game summary is enabled for signed-in users (default false). */
  workersAiSummaryEnabled?: boolean;
  elo: number;
  /** Glicko-2 rating deviation (RD). > 95 or < 5 AI games is treated as Provisional. */
  ratingDeviation: number;
  /** Last measured tactical puzzle rating from placement test or live puzzles (optional). */
  puzzleRating?: number;
  /** Glicko-2 rating deviation for tactical puzzle rating (default 150). */
  puzzleRd?: number;
  /** Glicko-2 volatility for tactical puzzle rating (default 0.06). */
  puzzleVolatility?: number;
  xp: number;
  level: number;
  streak: number;
  lastActiveDate: string; // YYYY-MM-DD
  preferredMethodology: MethodologyId;
  methodologyScores: Record<MethodologyId, number>;
  completedNodes: string[];
  completedPuzzles: string[];
  /** Completed branching interactive lesson IDs (capped at 100 unique IDs). */
  completedLessonIds?: string[];
  srsCards: Record<string, SrsCard>;
  puzzleRushBest: number;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  skills: PlayerSkills;
  dailyMissions: DailyMissions;
  eloHistory: number[];
  accuracyHistory: number[];
  gameArchive: GameRecord[];
}
