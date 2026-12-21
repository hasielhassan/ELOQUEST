/**
 * Framework-agnostic domain types for ELOQUEST.
 */

export type Locale = 'en' | 'es';
export type AppTheme = 'light' | 'dark';
export type BoardThemeId = 'forest' | 'walnut' | 'slate' | 'obsidian';
export type PieceColor = 'w' | 'b';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type AppRoute = 'home' | 'learn' | 'arena' | 'profile';
export type MethodologyId = 'tactical' | 'traps' | 'positional' | 'woodpecker';

export type MoveQuality =
  | 'brilliant'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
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

export interface DiagnosticTest {
  id: string;
  levelLabel: Record<Locale, string>;
  title: Record<Locale, string>;
  prompt: Record<Locale, string>;
  fen: string;
  solution: string[];
  hintText: Record<Locale, string>;
  hintArrow: BoardArrow;
  eloPoints: number;
  skill: keyof PlayerSkills;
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
  mode: 'stockfish' | 'friend';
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
  elo: number;
  xp: number;
  level: number;
  streak: number;
  lastActiveDate: string; // YYYY-MM-DD
  preferredMethodology: MethodologyId;
  methodologyScores: Record<MethodologyId, number>;
  completedNodes: string[];
  completedPuzzles: string[];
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
