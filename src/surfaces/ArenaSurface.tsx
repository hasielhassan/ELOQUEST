import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  Flag,
  Flame,
  GitBranch,
  Globe,
  Heart,
  Infinity as InfinityIcon,
  Lightbulb,
  Microscope,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Swords,
  Undo2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { BotSelectorPanel } from '../components/BotSelectorPanel';
import { ChessBoard } from '../components/ChessBoard';
import { EvalBar } from '../components/EvalBar';
import { EvalGraph, type EvalGraphPoint } from '../components/EvalGraph';
import { LichessGameBrowser } from '../components/LichessGameBrowser';
import { MoveHistoryPanel } from '../components/MoveHistoryPanel';
import { OnlineArenaPanel } from '../components/OnlineArenaPanel';
import { OpeningExplorerPanel } from '../components/OpeningExplorerPanel';
import { PlayerStrip } from '../components/PlayerStrip';
import { SyzygyTablebaseCard } from '../components/SyzygyTablebaseCard';
import {
  explainMoveWithCoach,
  generateBotBanterWithCoach,
  type CoachLlmTier,
} from '../core/ai/CoachLlmService';
import {
  DEFAULT_MAX_EDGE_SUMMARIES_PER_DAY,
  requestEdgeGameSummary,
  workersAiCoachProvider,
  type EdgeGameSummaryResponse,
} from '../core/ai/WorkersAiCoachProvider';
import {
  formatBlindfoldMoveAnnouncement,
  formatSanForSpeech,
  type SpokenGameStatus,
} from '../core/audio/SanSpeechFormatter';
import { soundEngine } from '../core/audio/SoundEngine';
import { webSpeechEngine } from '../core/audio/WebSpeechEngine';
import {
  generateChess960Position,
  type Chess960Position,
} from '../core/chess/Chess960';
import {
  ChessRules,
  STARTING_FEN,
  type GameStatus,
} from '../core/chess/ChessRules';
import {
  classifyMove,
  computeAverageAccuracy,
  formatEngineScore,
  scoreToWhiteCp,
} from '../core/chess/MoveClassifier';
import {
  identifyOpeningFromMoves,
  isBookPosition,
} from '../core/chess/OpeningsBook';
import { isPremoveExecutable, type PremoveSpec } from '../core/chess/premove';
import type { StudyGameRecord } from '../core/cloud/LichessService';
import {
  engineLinesToCandidates,
  selectBotPersonalityMove,
} from '../core/engine/BotPersonalityEngine';
import { maiaPriorProvider } from '../core/engine/MaiaPriorProvider';
import {
  getTurnFromFen,
  stockfishService,
} from '../core/engine/StockfishService';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type {
  AnalyzedMoveRecord,
  BoardArrow,
  EngineLine,
  EngineScore,
  GameRecord,
  MoveQuality,
  PieceColor,
  PromotionPiece,
  SquareBadge,
  VoiceVerbosity,
} from '../core/storage/types';
import {
  detectSacrificeMove,
  extractMoveFacts,
  type MoveFacts,
} from '../core/training/ChessFactExtractor';
import {
  buildCoachCommentary,
  narrateMoveFacts,
} from '../core/training/CoachAdvisor';
import {
  reviewPgnGame,
  type GameReviewResult,
  type ReviewProgress,
} from '../core/training/GameReviewService';
import { calculateEloDelta } from '../core/training/RatingEngine';
import {
  getBotById,
  HISTORICAL_BOTS,
  pickBotDialogue,
} from '../data/bots/historicalBots';
import { loadActiveSeasonalBots } from '../data/bots/seasonalPacks';
import type { BotDialogueEvent, BotProfile } from '../data/bots/types';
import {
  buildEscalatingRushQueue,
  loadPuzzlePack,
  PUZZLE_PACKS_BY_ID,
  type ExtendedPuzzle,
  type PuzzleBandId,
} from '../data/puzzlePacks';
import aiMatchImg from '../assets/ai-match.webp';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

type ArenaTab = 'play' | 'online' | 'rush' | 'analysis';
type PlaySubMode = 'ai' | 'friend';
type PlayVariant = 'standard' | 'chess960';
type RushMode = '3min' | '5min' | 'survival';
type RushBandSelection = 'all' | PuzzleBandId;

interface TimeControlOption {
  id: string;
  label: string;
  baseSeconds: number; // 0 = unlimited
  incrementSeconds: number;
}

const TIME_CONTROLS: TimeControlOption[] = [
  { id: '1+0', label: '1+0 Bullet', baseSeconds: 60, incrementSeconds: 0 },
  { id: '2+1', label: '2+1 Bullet', baseSeconds: 120, incrementSeconds: 1 },
  { id: '3+0', label: '3+0 Blitz', baseSeconds: 180, incrementSeconds: 0 },
  { id: '3+2', label: '3+2 Blitz', baseSeconds: 180, incrementSeconds: 2 },
  { id: '5+0', label: '5+0 Blitz', baseSeconds: 300, incrementSeconds: 0 },
  { id: '10+0', label: '10 min', baseSeconds: 600, incrementSeconds: 0 },
  { id: '15+10', label: '15+10', baseSeconds: 900, incrementSeconds: 10 },
  { id: '0+0', label: 'Unlimited', baseSeconds: 0, incrementSeconds: 0 },
];

const DEFAULT_HISTORICAL_BOT: BotProfile =
  getBotById('marie-antoinette') ?? HISTORICAL_BOTS[0];

const VOICE_MODES: ReadonlyArray<{ value: VoiceVerbosity; labelKey: TranslationKey }> = [
  { value: 'off', labelKey: 'voiceOff' },
  { value: 'moves', labelKey: 'voiceMoves' },
  { value: 'coach', labelKey: 'voiceCoach' },
  { value: 'blindfold', labelKey: 'voiceBlindfold' },
];

const RUSH_BAND_OPTIONS: ReadonlyArray<{ id: RushBandSelection; labelKey: TranslationKey }> = [
  { id: 'all', labelKey: 'rushBandAll' },
  { id: 'beginner', labelKey: 'rushBandBeginner' },
  { id: 'club', labelKey: 'rushBandClub' },
  { id: 'advanced', labelKey: 'rushBandAdvanced' },
  { id: 'master', labelKey: 'rushBandMaster' },
];

function resolveBotProfile(
  botId?: string,
  extraBots?: readonly BotProfile[],
): BotProfile {
  if (!botId) return DEFAULT_HISTORICAL_BOT;
  const normalized = botId.trim().toLowerCase();
  if (extraBots && extraBots.length > 0) {
    const match = extraBots.find((b) => b.id.toLowerCase() === normalized);
    if (match) return match;
  }
  return getBotById(normalized) ?? DEFAULT_HISTORICAL_BOT;
}

function statusToSpokenGameStatus(
  status: GameStatus,
  inCheck: boolean,
): SpokenGameStatus | undefined {
  if (status.type === 'checkmate') return 'checkmate';
  if (status.type === 'stalemate') return 'stalemate';
  if (status.over) return 'draw';
  if (inCheck) return 'check';
  return undefined;
}

interface BranchPracticeContext {
  startFen: string;
  sourceLabel: string;
  unratedPractice: boolean;
}

interface FinishedMatchSummary {
  result: 'win' | 'loss' | 'draw';
  termination: string;
  accuracy: number;
  eloDelta: number;
  xpEarned: number;
  pgn: string;
  unrated?: boolean;
}

interface StartMatchOptions {
  startFen?: string;
  sourceLabel?: string;
  unratedPractice?: boolean;
  botId?: string;
  playerColor?: PieceColor;
  playModeOverride?: PlaySubMode;
}

const CAPS_QUALITY_ORDER: ReadonlyArray<{
  quality: MoveQuality;
  labelKey: TranslationKey;
  color: string;
  bg: string;
}> = [
  { quality: 'brilliant', labelKey: 'moveQualityBrilliant', color: 'var(--text-accent)', bg: 'var(--bg-forest-subtle)' },
  { quality: 'great', labelKey: 'moveQualityGreat', color: 'var(--text-gold)', bg: 'var(--bg-gold-subtle)' },
  { quality: 'best', labelKey: 'moveQualityBest', color: 'var(--text-accent)', bg: 'var(--bg-forest-subtle)' },
  { quality: 'book', labelKey: 'moveQualityBook', color: 'var(--text-gold)', bg: 'var(--bg-gold-subtle)' },
  { quality: 'good', labelKey: 'moveQualityGood', color: 'var(--text-secondary)', bg: 'var(--bg-surface-subtle)' },
  { quality: 'inaccuracy', labelKey: 'moveQualityInaccuracy', color: 'var(--text-warning)', bg: 'var(--bg-warning-subtle)' },
  { quality: 'mistake', labelKey: 'moveQualityMistake', color: 'var(--text-coral)', bg: 'var(--bg-coral-subtle)' },
  { quality: 'miss', labelKey: 'moveQualityMiss', color: 'var(--text-coral)', bg: 'var(--bg-coral-subtle)' },
  { quality: 'blunder', labelKey: 'moveQualityBlunder', color: 'var(--text-danger)', bg: 'var(--bg-danger-subtle)' },
];

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildPgnFromMoves(
  startFen: string,
  moveList: readonly AnalyzedMoveRecord[],
): string {
  const chess = startFen && startFen !== STARTING_FEN ? new Chess(startFen) : new Chess();
  for (const m of moveList) {
    const clean = m.uci.trim().toLowerCase();
    if (clean.length < 4) break;
    try {
      const applied = chess.move({
        from: clean.slice(0, 2) as Square,
        to: clean.slice(2, 4) as Square,
        promotion: clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined,
      });
      if (!applied) break;
    } catch {
      break;
    }
  }
  return chess.pgn();
}

function extractPgnStartFen(pgn: string): string {
  try {
    const loader = new Chess();
    loader.loadPgn(pgn);
    const headerFen = loader.getHeaders().FEN;
    if (headerFen) return headerFen;
  } catch {
    // Fallback to standard starting FEN
  }
  return STARTING_FEN;
}

export const ArenaSurface: React.FC = () => {
  const {
    user,
    pwa,
    cloudUser,
    engineStatus,
    ensureEngineReady,
    arenaIntent,
    clearArenaIntent,
    pushToast,
    addXp,
    updatePuzzleRating,
    setPremoveEnabled,
    setVoiceVerbosity,
    setBlindfoldMode,
    setSelectedBotId,
    recordGameResult,
    recordPuzzleResult,
    updateUser,
  } = useApp();

  const es = user.locale === 'es';
  const labImportId = useId();
  const branchBotSelectId = useId();

  // Top-level Arena mode
  const [activeTab, setActiveTab] = useState<ArenaTab>('play');
  const [pendingOnlineRoom, setPendingOnlineRoom] = useState<string | null>(null);

  // ==================== PLAY (AI & FRIEND) STATE ====================
  const [inMatch, setInMatch] = useState<boolean>(false);
  const [playMode, setPlayMode] = useState<PlaySubMode>('ai');
  const [playVariant, setPlayVariant] = useState<PlayVariant>('standard');
  const [chess960Pos, setChess960Pos] = useState<Chess960Position>(() =>
    generateChess960Position(),
  );
  const [activeMatchVariant, setActiveMatchVariant] = useState<PlayVariant>('standard');
  const [activeChess960Id, setActiveChess960Id] = useState<number | null>(null);
  const [seasonalBots, setSeasonalBots] = useState<BotProfile[]>([]);
  const [seasonalPackNames, setSeasonalPackNames] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void loadActiveSeasonalBots({
      locale: user.locale,
      signal: controller.signal,
    })
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setSeasonalBots(res.bots);
        setSeasonalPackNames(res.packNames);
      })
      .catch(() => {
        // Offline or uncached seasonal pack manifest is non-fatal
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user.locale]);

  const allAvailableBots = useMemo<readonly BotProfile[]>(() => {
    if (seasonalBots.length === 0) return HISTORICAL_BOTS;
    const seen = new Set(HISTORICAL_BOTS.map((b) => b.id));
    const merged = [...HISTORICAL_BOTS];
    for (const bot of seasonalBots) {
      if (!seen.has(bot.id)) {
        seen.add(bot.id);
        merged.push(bot);
      }
    }
    return merged;
  }, [seasonalBots]);

  const selectedBot = useMemo<BotProfile>(
    () => resolveBotProfile(user.selectedBotId, seasonalBots),
    [user.selectedBotId, seasonalBots],
  );
  const [botDialogue, setBotDialogue] = useState<string>(() =>
    pickBotDialogue(resolveBotProfile(user.selectedBotId), 'opening', user.locale),
  );
  const [botLastFromBook, setBotLastFromBook] = useState<boolean>(false);
  const [timeControl, setTimeControl] = useState<TimeControlOption>(TIME_CONTROLS[5]);
  const [sidePref, setSidePref] = useState<'w' | 'b' | 'random'>('w');
  const [coachEnabled, setCoachEnabled] = useState<boolean>(true);
  const [autoFlipFriend, setAutoFlipFriend] = useState<boolean>(false);
  const [confirmMatchAction, setConfirmMatchAction] = useState<'resign' | 'new_game' | null>(null);

  // Active game refs/state
  const rulesRef = useRef<ChessRules>(new ChessRules());
  const [matchStartFen, setMatchStartFen] = useState<string>(STARTING_FEN);
  const [branchContext, setBranchContext] = useState<BranchPracticeContext | null>(null);
  const [fen, setFen] = useState<string>(STARTING_FEN);
  const [playerColor, setPlayerColor] = useState<PieceColor>('w');
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [moves, setMoves] = useState<AnalyzedMoveRecord[]>([]);
  const [viewPly, setViewPly] = useState<number>(0);
  const [evalScore, setEvalScore] = useState<EngineScore>({ type: 'cp', value: 15 });
  const [premove, setPremove] = useState<PremoveSpec | null>(null);
  const [coachMsg, setCoachMsg] = useState<{
    title: string;
    body: string;
    color?: string;
    tierUsed?: CoachLlmTier;
  }>({
    title: 'Coach Nova',
    body: es
      ? 'Stockfish 19 evaluará tus jugadas en tiempo real.'
      : 'Stockfish 19 will evaluate your moves in real time.',
    tierUsed: 'tier0-deterministic',
  });
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [aiThinking, setAiThinking] = useState<boolean>(false);
  const [finishedMatch, setFinishedMatch] = useState<FinishedMatchSummary | null>(null);
  const [gameOverModalOpen, setGameOverModalOpen] = useState<boolean>(false);
  const isMatchOver = Boolean(finishedMatch);

  // Clocks & synchronized refs (prevents stale closures across async engine replies)
  const [whiteSec, setWhiteSec] = useState<number>(600);
  const [blackSec, setBlackSec] = useState<number>(600);
  const matchActiveRef = useRef<boolean>(false);
  const matchEvalTokenRef = useRef<number>(0);
  const botDialogueTokenRef = useRef<number>(0);
  const playerColorRef = useRef<PieceColor>('w');
  const selectedBotRef = useRef<BotProfile>(selectedBot);
  const playModeRef = useRef<PlaySubMode>('ai');
  const activeMatchVariantRef = useRef<PlayVariant>('standard');
  const branchContextRef = useRef<BranchPracticeContext | null>(null);
  const premoveRef = useRef<PremoveSpec | null>(null);
  const voiceVerbosityRef = useRef<VoiceVerbosity>(user.voiceVerbosity ?? 'off');
  const blindfoldModeRef = useRef<boolean>(Boolean(user.blindfoldMode));
  const coachLlmEnabledRef = useRef<boolean>(user.coachLlmEnabled !== false);
  const maiaPriorEnabledRef = useRef<boolean>(Boolean(user.maiaPriorEnabled));
  const localeRef = useRef(user.locale);
  const prevEvalRef = useRef<{ score: EngineScore; bestMove: string | null; pv: string[] }>({
    score: { type: 'cp', value: 15 },
    bestMove: 'e2e4',
    pv: ['e2e4'],
  });
  const gameSavedRef = useRef<boolean>(false);

  useEffect(() => {
    playerColorRef.current = playerColor;
    selectedBotRef.current = selectedBot;
    playModeRef.current = playMode;
    activeMatchVariantRef.current = activeMatchVariant;
    branchContextRef.current = branchContext;
    voiceVerbosityRef.current = user.voiceVerbosity ?? 'off';
    blindfoldModeRef.current = Boolean(user.blindfoldMode);
    coachLlmEnabledRef.current = user.coachLlmEnabled !== false;
    maiaPriorEnabledRef.current = Boolean(user.maiaPriorEnabled);
    localeRef.current = user.locale;
  }, [
    playerColor,
    selectedBot,
    playMode,
    activeMatchVariant,
    branchContext,
    user.voiceVerbosity,
    user.blindfoldMode,
    user.coachLlmEnabled,
    user.maiaPriorEnabled,
    user.locale,
  ]);

  const triggerBotDialogue = useCallback(
    (bot: BotProfile, event: BotDialogueEvent, facts: MoveFacts | null = null) => {
      const token = ++botDialogueTokenRef.current;
      const loc = localeRef.current;
      setBotDialogue(pickBotDialogue(bot, event, loc));
      if (!coachLlmEnabledRef.current) return;

      void generateBotBanterWithCoach(bot, facts, event, loc)
        .then((res) => {
          if (
            botDialogueTokenRef.current === token &&
            res.validated &&
            res.tierUsed !== 'tier0-deterministic' &&
            res.text
          ) {
            setBotDialogue(res.text);
          }
        })
        .catch(() => {
          // Tier 0 fallback line is already shown
        });
    },
    [],
  );

  const announceMoveSpeech = useCallback(
    (params: {
      san: string;
      color: PieceColor;
      moveNumber: number;
      coachingText?: string;
      facts?: MoveFacts;
      gameStatus?: SpokenGameStatus;
    }) => {
      const verbosity = voiceVerbosityRef.current;
      if (verbosity === 'off') return;
      const loc = localeRef.current;

      if (verbosity === 'blindfold' || blindfoldModeRef.current) {
        const phrase = formatBlindfoldMoveAnnouncement(
          {
            san: params.san,
            color: params.color,
            moveNumber: params.moveNumber,
            coachingText: verbosity === 'blindfold' || verbosity === 'coach' ? params.coachingText : undefined,
            facts: params.facts,
            gameStatus: params.gameStatus,
          },
          loc,
        );
        void webSpeechEngine.speak(phrase, { locale: loc, category: 'blindfold' });
        return;
      }

      if (verbosity === 'coach') {
        const moveText = formatSanForSpeech(params.san, loc, {
          color: params.color,
          facts: params.facts,
          gameStatus: params.gameStatus,
        });
        const combined = params.coachingText
          ? `${moveText}. ${params.coachingText}`
          : moveText;
        void webSpeechEngine.speak(combined, { locale: loc, category: 'coach' });
        return;
      }

      const moveText = formatSanForSpeech(params.san, loc, {
        color: params.color,
        facts: params.facts,
        gameStatus: params.gameStatus,
      });
      void webSpeechEngine.speak(moveText, { locale: loc, category: 'move' });
    },
    [],
  );

  const handleEnableBlindfoldVoice = useCallback(() => {
    const nextEnabled = !(Boolean(user.blindfoldMode) && user.voiceVerbosity === 'blindfold');
    setBlindfoldMode(nextEnabled);
    setVoiceVerbosity(nextEnabled ? 'blindfold' : 'off');
    if (nextEnabled) {
      webSpeechEngine.unlock();
    }
  }, [setBlindfoldMode, setVoiceVerbosity, user.blindfoldMode, user.voiceVerbosity]);

  const updatePremove = useCallback((next: PremoveSpec | null) => {
    premoveRef.current = next;
    setPremove(next);
  }, []);

  // ==================== PUZZLE RUSH STATE ====================
  const [rushMode, setRushMode] = useState<RushMode>('3min');
  const [rushBand, setRushBand] = useState<RushBandSelection>('all');
  const [rushRunning, setRushRunning] = useState<boolean>(false);
  const [rushScore, setRushScore] = useState<number>(0);
  const [rushLives, setRushLives] = useState<number>(3);
  const [rushTime, setRushTime] = useState<number>(180);
  const [rushQueue, setRushQueue] = useState<ExtendedPuzzle[]>([]);
  const [rushStep, setRushStep] = useState<number>(0);
  const [rushFen, setRushFen] = useState<string>(STARTING_FEN);
  const [rushSideToMove, setRushSideToMove] = useState<PieceColor>('w');
  const [rushLastMove, setRushLastMove] = useState<{ from: string; to: string } | null>(null);
  const [rushBadge, setRushBadge] = useState<SquareBadge | null>(null);
  const [rushLocked, setRushLocked] = useState<boolean>(false);
  const rushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rushSummary, setRushSummary] = useState<{
    reason: string;
    score: number;
    xp: number;
    isRecord: boolean;
    puzzleRating: number;
  } | null>(null);

  // ==================== STOCKFISH LAB (ANALYSIS) STATE ====================
  const labRulesRef = useRef<ChessRules>(new ChessRules());
  const labReqIdRef = useRef<number>(0);
  const labReviewAbortRef = useRef<AbortController | null>(null);
  const [labStartFen, setLabStartFen] = useState<string>(STARTING_FEN);
  const [labFen, setLabFen] = useState<string>(STARTING_FEN);
  const [labOrientation, setLabOrientation] = useState<PieceColor>('w');
  const [labMoves, setLabMoves] = useState<AnalyzedMoveRecord[]>([]);
  const [labPly, setLabPly] = useState<number>(0);
  const [labLines, setLabLines] = useState<EngineLine[]>([]);
  const [labDepth, setLabDepth] = useState<number>(0);
  const [labBusy, setLabBusy] = useState<boolean>(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [labImportText, setLabImportText] = useState<string>('');
  const [labImportOpen, setLabImportOpen] = useState<boolean>(false);
  const [labBrowserOpen, setLabBrowserOpen] = useState<boolean>(true);
  const [labReview, setLabReview] = useState<GameReviewResult | null>(null);
  const [labReviewRunning, setLabReviewRunning] = useState<boolean>(false);
  const [labReviewProgress, setLabReviewProgress] = useState<ReviewProgress | null>(null);
  const [labReviewError, setLabReviewError] = useState<string | null>(null);
  const edgeSummaryAbortRef = useRef<AbortController | null>(null);
  const [edgeSummaryLoading, setEdgeSummaryLoading] = useState<boolean>(false);
  const [edgeSummaryResult, setEdgeSummaryResult] = useState<EdgeGameSummaryResponse | null>(null);

  // Clean up any in-flight CAPS review, Edge AI summary, rush timers, or active speech on unmount
  useEffect(() => {
    return () => {
      labReviewAbortRef.current?.abort();
      edgeSummaryAbortRef.current?.abort();
      if (rushTimerRef.current) clearTimeout(rushTimerRef.current);
      webSpeechEngine.stop();
    };
  }, []);

  // Helper to copy text cleanly
  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    pushToast(`${label} ${es ? 'copiado' : 'copied'}`, 'info');
  };

  // ==================== STOCKFISH LAB ENGINE RUNNER ====================
  const runLabAnalysis = useCallback(
    async (targetFen: string) => {
      const reqId = ++labReqIdRef.current;
      setLabBusy(true);
      setLabError(null);
      setLabLines([]);
      setLabDepth(0);

      const posStatus = new ChessRules(targetFen).getStatus();
      if (posStatus.over) {
        if (labReqIdRef.current === reqId) {
          setLabBusy(false);
        }
        return;
      }

      try {
        await ensureEngineReady();
        if (labReqIdRef.current !== reqId) return;

        const res = await stockfishService.analyze({
          fen: targetFen,
          depth: 14,
          multiPV: 3,
          onUpdate: (lines, depth) => {
            if (labReqIdRef.current !== reqId) return;
            setLabLines(lines);
            setLabDepth(depth);
          },
        });
        if (labReqIdRef.current !== reqId) return;

        setLabLines(res.lines);
        setLabDepth(res.depth);
        if (res.lines.length === 0) {
          setLabError(t(user.locale, 'arenaEngineErrorBody'));
        }
      } catch (err) {
        if (labReqIdRef.current !== reqId) return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : t(user.locale, 'arenaEngineErrorBody');
        setLabError(message);
      } finally {
        if (labReqIdRef.current === reqId) {
          setLabBusy(false);
        }
      }
    },
    [ensureEngineReady, user.locale],
  );

  const resetLabReviewState = useCallback(() => {
    labReviewAbortRef.current?.abort();
    labReviewAbortRef.current = null;
    edgeSummaryAbortRef.current?.abort();
    edgeSummaryAbortRef.current = null;
    setLabReview(null);
    setLabReviewRunning(false);
    setLabReviewProgress(null);
    setLabReviewError(null);
    setEdgeSummaryLoading(false);
    setEdgeSummaryResult(null);
  }, []);

  const handleRequestEdgeSummary = useCallback(async () => {
    if (!labReview || !cloudUser || !user.workersAiSummaryEnabled || edgeSummaryLoading) {
      return;
    }
    edgeSummaryAbortRef.current?.abort();
    const controller = new AbortController();
    edgeSummaryAbortRef.current = controller;
    setEdgeSummaryLoading(true);
    try {
      const response = await requestEdgeGameSummary(
        {
          opening: labReview.opening,
          caps: labReview.caps,
          turningPoints: labReview.turningPoints,
          totalPlies: labReview.plies.length,
        },
        user.locale,
        controller.signal,
      );
      if (edgeSummaryAbortRef.current === controller) {
        setEdgeSummaryResult(response);
      }
    } finally {
      if (edgeSummaryAbortRef.current === controller) {
        setEdgeSummaryLoading(false);
      }
    }
  }, [cloudUser, edgeSummaryLoading, labReview, user.locale, user.workersAiSummaryEnabled]);

  const loadPgnIntoLab = useCallback(
    (pgn: string, existingAnalyses?: AnalyzedMoveRecord[]) => {
      const parser = new ChessRules();
      if (!parser.loadPgn(pgn)) {
        pushToast(es ? 'PGN inválido' : 'Invalid PGN', 'error');
        return;
      }
      resetLabReviewState();
      const startFen = extractPgnStartFen(pgn);
      const hist = parser.historyVerbose();
      const sim = new ChessRules(startFen);
      const built: AnalyzedMoveRecord[] = [];
      hist.forEach((m, idx) => {
        sim.makeUciMove(m.uci);
        const preserved =
          existingAnalyses &&
          existingAnalyses[idx] &&
          existingAnalyses[idx].uci.toLowerCase() === m.uci.toLowerCase()
            ? existingAnalyses[idx]
            : undefined;
        built.push({
          ply: idx + 1,
          san: m.san,
          uci: m.uci,
          fenAfter: sim.fen(),
          evalWhiteCp: preserved ? preserved.evalWhiteCp : 0,
          scoreDisplay: preserved ? preserved.scoreDisplay : '0.0',
          classification: preserved?.classification,
          bestMoveUci: preserved?.bestMoveUci,
        });
      });
      labRulesRef.current = parser;
      setLabStartFen(startFen);
      setLabMoves(built);
      setLabPly(built.length);
      setLabFen(parser.fen());
      setActiveTab('analysis');
      void runLabAnalysis(parser.fen());
    },
    [es, pushToast, resetLabReviewState, runLabAnalysis],
  );

  const handleCancelFullReview = useCallback(() => {
    labReviewAbortRef.current?.abort();
    labReviewAbortRef.current = null;
    setLabReviewRunning(false);
    setLabReviewProgress(null);
  }, []);

  const handleRunFullReview = useCallback(async () => {
    if (labMoves.length === 0 || labReviewRunning) return;
    labReviewAbortRef.current?.abort();
    const controller = new AbortController();
    labReviewAbortRef.current = controller;

    setLabReviewRunning(true);
    setLabReviewError(null);
    setLabReviewProgress({
      phase: 'pass1',
      done: 0,
      total: labMoves.length,
      percent: 0,
    });

    try {
      const pgn = buildPgnFromMoves(labStartFen, labMoves);
      const result = await reviewPgnGame(pgn, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (!controller.signal.aborted) {
            setLabReviewProgress(progress);
          }
        },
      });
      if (controller.signal.aborted) return;

      setLabReview(result);
      setLabMoves(
        result.plies.map((rp) => ({
          ply: rp.ply,
          san: rp.san,
          uci: rp.uci,
          fenAfter: rp.fenAfter,
          evalWhiteCp: rp.evalWhiteCp,
          scoreDisplay: rp.scoreDisplay,
          classification: rp.classification,
          bestMoveUci: rp.bestUci ?? undefined,
        })),
      );
      soundEngine.play('success');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setLabReviewError(t(user.locale, 'arenaReviewError'));
    } finally {
      if (labReviewAbortRef.current === controller) {
        labReviewAbortRef.current = null;
        setLabReviewRunning(false);
      }
    }
  }, [labMoves, labReviewRunning, labStartFen, user.locale]);

  // Handle cross-surface launch intents (e.g. from Home, Profile Game Archive, or Branch-to-Bot)
  useEffect(() => {
    if (!arenaIntent) return;
    if (arenaIntent.tab === 'rush') {
      setActiveTab('rush');
    } else if (arenaIntent.tab === 'analysis') {
      setActiveTab('analysis');
      const archived = arenaIntent.reviewGameId
        ? user.gameArchive.find((g) => g.id === arenaIntent.reviewGameId)
        : arenaIntent.pgn
          ? user.gameArchive.find((g) => g.pgn === arenaIntent.pgn)
          : undefined;
      const targetPgn = arenaIntent.pgn || archived?.pgn;
      if (targetPgn) {
        loadPgnIntoLab(targetPgn, archived?.moveAnalyses);
      } else if (arenaIntent.fen) {
        resetLabReviewState();
        const r = new ChessRules(arenaIntent.fen);
        labRulesRef.current = r;
        setLabStartFen(r.fen());
        setLabMoves([]);
        setLabPly(0);
        setLabFen(r.fen());
        void runLabAnalysis(r.fen());
      } else {
        void runLabAnalysis(labFen);
      }
    } else if (arenaIntent.tab === 'online') {
      setFinishedMatch(null);
      setGameOverModalOpen(false);
      setInMatch(false);
      setActiveTab('online');
      if (arenaIntent.roomCode) {
        setPendingOnlineRoom(arenaIntent.roomCode);
      }
    } else if (arenaIntent.tab === 'friend') {
      setPlayMode('friend');
      setFinishedMatch(null);
      setGameOverModalOpen(false);
      setInMatch(false);
      setActiveTab('play');
    } else if (arenaIntent.startFen) {
      const sim = new ChessRules(arenaIntent.startFen);
      if (arenaIntent.initialMoves) {
        for (const uci of arenaIntent.initialMoves) {
          sim.makeUciMove(uci);
        }
      }
      setActiveTab('play');
      startMatch({
        startFen: sim.fen(),
        sourceLabel: arenaIntent.sourceLabel,
        unratedPractice: arenaIntent.unratedPractice ?? true,
        botId: arenaIntent.botId,
        playerColor: arenaIntent.playerColor,
        playModeOverride: 'ai',
      });
    } else {
      setPlayMode('ai');
      setFinishedMatch(null);
      setGameOverModalOpen(false);
      setInMatch(false);
      setActiveTab('play');
    }
    clearArenaIntent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arenaIntent]);

  // Trigger Lab analysis when entering Analysis tab
  useEffect(() => {
    if (activeTab === 'analysis') {
      void runLabAnalysis(labFen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // ==================== CLOCK TIMER FOR ACTIVE MATCH ====================
  useEffect(() => {
    if (!inMatch || timeControl.baseSeconds === 0 || isMatchOver) return;
    const interval = setInterval(() => {
      const turn = rulesRef.current.turn();
      if (turn === 'w') {
        setWhiteSec((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            finishMatchByTimeout('w');
            return 0;
          }
          return prev - 1;
        });
      } else {
        setBlackSec((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            finishMatchByTimeout('b');
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMatch, timeControl.baseSeconds, isMatchOver, fen]);

  // ==================== PUZZLE RUSH TIMER ====================
  useEffect(() => {
    if (!rushRunning || rushMode === 'survival') return;
    const timer = setInterval(() => {
      setRushTime((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          endRush(t(localeRef.current, 'rushTimeUp'), rushScore);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rushRunning, rushMode, rushScore]);

  // Keyboard navigation for move history (ArrowLeft / ArrowRight)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      if (activeTab === 'play' && inMatch) {
        if (e.key === 'ArrowLeft') setViewPly((p) => Math.max(0, p - 1));
        if (e.key === 'ArrowRight') setViewPly((p) => Math.min(moves.length, p + 1));
      } else if (activeTab === 'analysis') {
        if (e.key === 'ArrowLeft') {
          const next = Math.max(0, labPly - 1);
          selectLabPly(next);
        }
        if (e.key === 'ArrowRight') {
          const next = Math.min(labMoves.length, labPly + 1);
          selectLabPly(next);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, inMatch, moves.length, labPly, labMoves.length]);

  // ==================== MATCH LIFECYCLE ====================
  const finalizeGame = (
    status: GameStatus,
    currentMoves: AnalyzedMoveRecord[],
    forcedTermination?: string,
  ) => {
    if (gameSavedRef.current) return;
    gameSavedRef.current = true;
    matchActiveRef.current = false;
    updatePremove(null);

    const activePlayMode = playModeRef.current;
    const activePlayerColor = playerColorRef.current;
    const activeBot = selectedBotRef.current;
    const activeBranch = branchContextRef.current;
    const isUnrated = Boolean(activeBranch?.unratedPractice);

    let result: 'win' | 'loss' | 'draw' = 'draw';
    if (status.winner) {
      result =
        activePlayMode === 'friend'
          ? status.winner === 'w'
            ? 'win'
            : 'loss'
          : status.winner === activePlayerColor
            ? 'win'
            : 'loss';
    }

    if (activePlayMode === 'ai') {
      if (result === 'win') {
        triggerBotDialogue(activeBot, 'loss');
      } else if (result === 'loss') {
        triggerBotDialogue(activeBot, 'win');
      }
    }

    const startTurn = new ChessRules(matchStartFen).turn();
    const playerMoveAccs = currentMoves
      .filter((m, idx) => {
        const isWhiteMove = startTurn === 'w' ? idx % 2 === 0 : idx % 2 === 1;
        return (
          m.classification &&
          (activePlayMode === 'friend' ||
            (activePlayerColor === 'w' ? isWhiteMove : !isWhiteMove))
        );
      })
      .map((m) => m.classification!.accuracy);

    const accuracy =
      playerMoveAccs.length > 0 ? computeAverageAccuracy(playerMoveAccs) : 82;

    const eloDelta =
      !isUnrated && activePlayMode === 'ai'
        ? calculateEloDelta(
            user.elo,
            activeBot.estimatedElo,
            result,
            user.gamesPlayed,
            user.ratingDeviation,
          )
        : 0;
    const xpEarned = isUnrated
      ? result === 'win'
        ? 45
        : 20
      : result === 'win'
        ? 120
        : result === 'draw'
          ? 75
          : 45;

    const termination =
      forcedTermination ??
      (status.type === 'checkmate'
        ? es
          ? 'Jaque mate'
          : 'Checkmate'
        : status.type === 'stalemate'
          ? es
            ? 'Ahogado'
            : 'Stalemate'
          : status.type === 'threefold'
            ? es
              ? 'Triple repetición'
              : 'Threefold repetition'
            : status.type === 'insufficient'
              ? es
                ? 'Material insuficiente'
                : 'Insufficient material'
              : es
                ? 'Tablas'
                : 'Draw');

    const pgn = rulesRef.current.pgn();
    if (!isUnrated) {
      const record: GameRecord = {
        id: `g_${Date.now()}`,
        playedAt: Date.now(),
        mode: activePlayMode === 'ai' ? 'stockfish' : 'friend',
        playerColor: activePlayerColor,
        opponentName:
          activePlayMode === 'ai'
            ? activeBot.name
            : es
              ? 'Amigo (local)'
              : 'Local friend',
        opponentElo: activePlayMode === 'ai' ? activeBot.estimatedElo : user.elo,
        timeControlLabel: timeControl.label,
        result,
        termination,
        accuracy,
        eloDelta,
        pgn,
        finalFen: rulesRef.current.fen(),
        movesCount: currentMoves.length,
        moveAnalyses: currentMoves,
      };
      recordGameResult(record);
    }

    addXp(
      xpEarned,
      isUnrated
        ? t(user.locale, 'branchBannerTitle')
        : activePlayMode === 'ai'
          ? activeBot.name
          : 'Pass & Play',
    );
    soundEngine.play(result === 'win' ? 'victory' : 'check');

    setFinishedMatch({
      result,
      termination,
      accuracy,
      eloDelta,
      xpEarned,
      pgn,
      unrated: isUnrated,
    });
    setGameOverModalOpen(true);
  };

  const finishMatchByTimeout = (flaggedColor: PieceColor) => {
    const winner: PieceColor = flaggedColor === 'w' ? 'b' : 'w';
    finalizeGame(
      { over: true, type: 'checkmate', winner },
      moves,
      es ? 'Tiempo agotado' : 'Time out',
    );
  };

  const triggerStockfishReply = async (currentMoves: AnalyzedMoveRecord[]) => {
    if (!matchActiveRef.current) return;
    const token = ++matchEvalTokenRef.current;
    const activeBot = selectedBotRef.current;
    setAiThinking(true);
    const startedAt = Date.now();
    try {
      await ensureEngineReady();
      if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;

      const currentFen = rulesRef.current.fen();
      const moverColor = rulesRef.current.turn();
      const uciHistory = currentMoves.map((m) => m.uci);
      const isChess960 = activeMatchVariantRef.current === 'chess960';
      const selection = await selectBotPersonalityMove(currentFen, activeBot, {
        uciHistory,
        externalPrior: maiaPriorEnabledRef.current
          ? maiaPriorProvider.getMovePriors
          : undefined,
        ...(isChess960
          ? {
              evaluateCandidates: async (evalFen, depth, multiPV) => {
                const res = await stockfishService.analyze({
                  fen: evalFen,
                  depth,
                  multiPV,
                  chess960: true,
                });
                const cands = engineLinesToCandidates(res.lines, getTurnFromFen(evalFen));
                if (cands.length === 0 && res.bestMove) {
                  return [{ uci: res.bestMove.toLowerCase(), cp: 0 }];
                }
                return cands;
              },
            }
          : {}),
      });
      if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;

      // Apply realistic human-like think pacing (bounded so UI stays responsive)
      const targetDelayMs = Math.min(2200, Math.max(0, selection.thinkDelayMs));
      const elapsedMs = Date.now() - startedAt;
      if (targetDelayMs > elapsedMs) {
        await new Promise<void>((resolve) => setTimeout(resolve, targetDelayMs - elapsedMs));
      }
      if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;

      let uci: string | null = selection.uci;
      if (!uci) {
        const legal = rulesRef.current.getLegalMoves();
        uci = legal[0]?.uci ?? null;
      }
      if (!uci) return;

      const moved = rulesRef.current.makeUciMove(uci);
      if (!moved) return;

      setBotLastFromBook(selection.source === 'book');
      if (selection.cpLoss >= 180) {
        triggerBotDialogue(activeBot, 'blunder');
      } else if (moved.san.includes('#')) {
        triggerBotDialogue(activeBot, 'win');
      }

      // Apply Fischer increment to bot clock
      if (timeControl.incrementSeconds > 0) {
        if (playerColorRef.current === 'w') {
          setBlackSec((s) => s + timeControl.incrementSeconds);
        } else {
          setWhiteSec((s) => s + timeControl.incrementSeconds);
        }
      }

      const afterFen = rulesRef.current.fen();
      // Quick background eval so we know the best response for player's upcoming move
      let nextScore: EngineScore = evalScore;
      let nextBest: string | null = null;
      let nextPv: string[] = [];
      try {
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
          chess960: isChess960,
        });
        if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
        if (evalRes.lines[0]?.score) nextScore = evalRes.lines[0].score;
        nextBest = evalRes.bestMove;
        nextPv = evalRes.lines[0]?.pv ?? [];
      } catch {
        // fallback to previous score
      }

      prevEvalRef.current = { score: nextScore, bestMove: nextBest, pv: nextPv };
      setEvalScore(nextScore);

      const newRec: AnalyzedMoveRecord = {
        ply: currentMoves.length + 1,
        san: moved.san,
        uci: moved.uci,
        fenAfter: afterFen,
        evalWhiteCp: scoreToWhiteCp(nextScore),
        scoreDisplay: formatEngineScore(nextScore),
      };

      const updatedMoves = [...currentMoves, newRec];
      setMoves(updatedMoves);
      setViewPly(updatedMoves.length);
      setFen(afterFen);
      setBadge(null);

      const inCheckNow = rulesRef.current.inCheck();
      soundEngine.play(
        inCheckNow
          ? 'check'
          : moved.isCastle
            ? 'castle'
            : moved.captured
              ? 'capture'
              : 'move',
      );

      const status = rulesRef.current.getStatus();
      announceMoveSpeech({
        san: moved.san,
        color: moverColor,
        moveNumber: Math.ceil(updatedMoves.length / 2),
        gameStatus: statusToSpokenGameStatus(status, inCheckNow),
      });

      if (status.over) {
        finalizeGame(status, updatedMoves);
      }
    } finally {
      setAiThinking(false);
    }
  };

  const startMatch = (options?: StartMatchOptions) => {
    void ensureEngineReady();
    webSpeechEngine.unlock();
    stockfishService.newGame();
    const token = ++matchEvalTokenRef.current;
    updatePremove(null);

    const resolvedMode: PlaySubMode = options?.playModeOverride ?? playModeRef.current;
    if (resolvedMode !== playModeRef.current) {
      playModeRef.current = resolvedMode;
      setPlayMode(resolvedMode);
    }

    const resolvedBot = options?.botId
      ? resolveBotProfile(options.botId, seasonalBots)
      : selectedBotRef.current;
    if (resolvedBot.id !== selectedBotRef.current.id) {
      selectedBotRef.current = resolvedBot;
      setSelectedBotId(resolvedBot.id);
    }
    setBotLastFromBook(false);
    triggerBotDialogue(resolvedBot, 'opening');

    const isCustomBranch = Boolean(options?.startFen);
    const isChess960Match = !isCustomBranch && playVariant === 'chess960';
    const nextVariant: PlayVariant = isChess960Match ? 'chess960' : 'standard';
    activeMatchVariantRef.current = nextVariant;
    setActiveMatchVariant(nextVariant);
    setActiveChess960Id(isChess960Match ? chess960Pos.id : null);

    const requestedFen = options?.startFen?.trim() || (isChess960Match ? chess960Pos.fen : '');
    const initialRules = requestedFen ? new ChessRules(requestedFen) : new ChessRules();
    const resolvedStartFen = initialRules.fen();

    rulesRef.current = initialRules;
    gameSavedRef.current = false;
    matchActiveRef.current = true;
    setConfirmMatchAction(null);
    setMatchStartFen(resolvedStartFen);

    const nextBranch: BranchPracticeContext | null = isCustomBranch
      ? {
          startFen: resolvedStartFen,
          sourceLabel:
            options?.sourceLabel || t(user.locale, 'branchBannerTitle'),
          unratedPractice: options?.unratedPractice ?? true,
        }
      : null;
    branchContextRef.current = nextBranch;
    setBranchContext(nextBranch);

    const chosenColor: PieceColor =
      resolvedMode === 'friend'
        ? 'w'
        : options?.playerColor
          ? options.playerColor
          : isCustomBranch
            ? initialRules.turn()
            : sidePref === 'random'
              ? Math.random() < 0.5
                ? 'w'
                : 'b'
              : sidePref;

    playerColorRef.current = chosenColor;
    setPlayerColor(chosenColor);
    setOrientation(chosenColor);
    setFen(resolvedStartFen);
    setMoves([]);
    setViewPly(0);
    setArrows([]);
    setBadge(null);
    setFinishedMatch(null);
    setGameOverModalOpen(false);
    setEvalScore({ type: 'cp', value: 15 });
    prevEvalRef.current = {
      score: { type: 'cp', value: 15 },
      bestMove: resolvedStartFen === STARTING_FEN ? 'e2e4' : null,
      pv: resolvedStartFen === STARTING_FEN ? ['e2e4'] : [],
    };
    setWhiteSec(timeControl.baseSeconds);
    setBlackSec(timeControl.baseSeconds);
    setCoachMsg({
      title: 'Coach Nova · Stockfish 19',
      body: isCustomBranch
        ? t(user.locale, 'branchUnratedNote')
        : resolvedMode === 'ai'
          ? `${tf(user.locale, 'botsPlayVs', { name: resolvedBot.name })} (${tf(user.locale, 'botsEloBadge', { elo: resolvedBot.estimatedElo })}).`
          : es
            ? 'Partida local contra un amigo. Mueven las blancas primero.'
            : 'Local pass and play match started. White moves first.',
      tierUsed: 'tier0-deterministic',
    });

    setInMatch(true);
    soundEngine.play('success');

    const startStatus = initialRules.getStatus();
    if (startStatus.over) {
      finalizeGame(startStatus, []);
      return;
    }

    if (resolvedMode === 'ai' && initialRules.turn() !== chosenColor) {
      setTimeout(() => {
        if (matchActiveRef.current && matchEvalTokenRef.current === token) {
          void triggerStockfishReply([]);
        }
      }, 280);
    } else if ((isCustomBranch || isChess960Match) && coachEnabled) {
      // Seed prevEvalRef accurately for custom or Chess960 starting positions
      void (async () => {
        try {
          await ensureEngineReady();
          if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
          const res = await stockfishService.analyze({
            fen: resolvedStartFen,
            depth: 9,
            multiPV: 1,
            chess960: isChess960Match,
          });
          if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
          const score = res.lines[0]?.score ?? { type: 'cp', value: 0 };
          prevEvalRef.current = {
            score,
            bestMove: res.bestMove,
            pv: res.lines[0]?.pv ?? [],
          };
          setEvalScore(score);
        } catch {
          // Ignore interrupted warm-up eval
        }
      })();
    }
  };

  const exitToMatchSetup = () => {
    matchActiveRef.current = false;
    updatePremove(null);
    setBranchContext(null);
    setFinishedMatch(null);
    setGameOverModalOpen(false);
    setInMatch(false);
  };

  const handleRematch = () => {
    setGameOverModalOpen(false);
    if (branchContext) {
      startMatch({
        startFen: branchContext.startFen,
        sourceLabel: branchContext.sourceLabel,
        unratedPractice: branchContext.unratedPractice,
        playerColor,
        playModeOverride: 'ai',
      });
    } else {
      startMatch();
    }
  };

  const handleMatchMove = async (
    from: string,
    to: string,
    promotion?: PromotionPiece,
  ) => {
    if (aiThinking || isMatchOver) return;
    webSpeechEngine.unlock();
    // If inspecting earlier ply, snap to live board
    if (viewPly !== moves.length) {
      setViewPly(moves.length);
      return;
    }

    const token = ++matchEvalTokenRef.current;
    const moverColor = rulesRef.current.turn();
    const beforeSnapshot = { ...prevEvalRef.current };
    const beforeRules = rulesRef.current.clone();
    const beforeFen = beforeRules.fen();

    const moved = rulesRef.current.makeMove(from, to, promotion);
    if (!moved) return;

    // Increment clock
    if (timeControl.incrementSeconds > 0) {
      if (moverColor === 'w') setWhiteSec((s) => s + timeControl.incrementSeconds);
      else setBlackSec((s) => s + timeControl.incrementSeconds);
    }

    const afterFen = rulesRef.current.fen();
    setFen(afterFen);
    setArrows([]);

    const inCheckNow = rulesRef.current.inCheck();
    soundEngine.play(
      inCheckNow
        ? 'check'
        : moved.isCastle
          ? 'castle'
          : moved.captured
            ? 'capture'
            : 'move',
    );

    const status = rulesRef.current.getStatus();
    const moveNumber = Math.ceil((moves.length + 1) / 2);

    // Evaluate with Stockfish 19 for genuine move classification & Tier 0 Coach Nova narration
    let scoreAfter: EngineScore = beforeSnapshot.score;
    let classification = undefined;
    let spokenCoachText: string | undefined;
    let spokenFacts: MoveFacts | undefined;
    if (coachEnabled && !status.over) {
      try {
        await ensureEngineReady();
        const isChess960 = activeMatchVariantRef.current === 'chess960';
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
          chess960: isChess960,
        });
        if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
        if (evalRes.lines[0]?.score) {
          scoreAfter = evalRes.lines[0].score;
        }

        const evalBeforeWhiteCp = scoreToWhiteCp(beforeSnapshot.score);
        const evalAfterWhiteCp = scoreToWhiteCp(scoreAfter);
        const afterForMoverCp =
          moverColor === 'w' ? evalAfterWhiteCp : -evalAfterWhiteCp;
        const isBook =
          matchStartFen === STARTING_FEN &&
          moves.length < 14 &&
          isBookPosition(afterFen);
        const isSacrifice = isBook
          ? false
          : detectSacrificeMove(beforeFen, moved.uci, afterForMoverCp);

        classification = classifyMove({
          moverColor,
          playedUci: moved.uci,
          bestUci: beforeSnapshot.bestMove,
          scoreBeforeWhite: beforeSnapshot.score,
          scoreAfterWhite: scoreAfter,
          isBook,
          isSacrifice,
        });

        const bestSan = beforeSnapshot.bestMove
          ? beforeRules.uciLineToSan([beforeSnapshot.bestMove], 1)[0]
          : null;
        const commentary = buildCoachCommentary({
          classification,
          playedSan: moved.san,
          bestSan,
          scoreDisplay: formatEngineScore(scoreAfter),
          locale: user.locale,
        });
        const facts = extractMoveFacts({
          fenBefore: beforeFen,
          fenAfter: afterFen,
          playedUci: moved.uci,
          playedSan: moved.san,
          bestUci: beforeSnapshot.bestMove ?? undefined,
          bestSan: bestSan ?? undefined,
          pvUci: beforeSnapshot.pv,
          evalBeforeCp: evalBeforeWhiteCp,
          evalAfterCp: evalAfterWhiteCp,
          quality: classification.quality,
        });
        const groundedBody = narrateMoveFacts(facts, user.locale);
        spokenFacts = facts;
        spokenCoachText = groundedBody || commentary.body;

        setCoachMsg({
          title: commentary.title,
          body: spokenCoachText,
          color: classification.color,
          tierUsed: 'tier0-deterministic',
        });

        if (coachLlmEnabledRef.current) {
          const coachTitle = commentary.title;
          const coachColor = classification.color;
          const coachLocale = user.locale;
          void explainMoveWithCoach(facts, coachLocale)
            .then((res) => {
              if (
                matchActiveRef.current &&
                matchEvalTokenRef.current === token &&
                res.validated &&
                res.tierUsed !== 'tier0-deterministic' &&
                res.text
              ) {
                setCoachMsg({
                  title: coachTitle,
                  body: res.text,
                  color: coachColor,
                  tierUsed: res.tierUsed,
                });
              }
            })
            .catch(() => {
              // Keep instant Tier 0 explanation
            });
        }

        setBadge({
          square: moved.to,
          symbol: classification.symbol,
          color: classification.color,
        });
        if (classification.quality === 'brilliant') {
          soundEngine.play('brilliant');
          if (playModeRef.current === 'ai') {
            triggerBotDialogue(selectedBotRef.current, 'brilliant', facts);
          }
        } else if (classification.quality === 'blunder' && playModeRef.current === 'ai') {
          triggerBotDialogue(selectedBotRef.current, 'blunder', facts);
        }
        setEvalScore(scoreAfter);
        prevEvalRef.current = {
          score: scoreAfter,
          bestMove: evalRes.bestMove,
          pv: evalRes.lines[0]?.pv ?? [],
        };
      } catch {
        // Keep playing seamlessly if evaluation is interrupted
      }
    }

    announceMoveSpeech({
      san: moved.san,
      color: moverColor,
      moveNumber,
      coachingText: spokenCoachText,
      facts: spokenFacts,
      gameStatus: statusToSpokenGameStatus(status, inCheckNow),
    });

    const newRec: AnalyzedMoveRecord = {
      ply: moves.length + 1,
      san: moved.san,
      uci: moved.uci,
      fenAfter: afterFen,
      evalWhiteCp: scoreToWhiteCp(scoreAfter),
      scoreDisplay: formatEngineScore(scoreAfter),
      classification,
      bestMoveUci: beforeSnapshot.bestMove ?? undefined,
    };

    const updatedMoves = [...moves, newRec];
    setMoves(updatedMoves);
    setViewPly(updatedMoves.length);

    if (status.over) {
      finalizeGame(status, updatedMoves);
      return;
    }

    if (playModeRef.current === 'friend' && autoFlipFriend) {
      setOrientation(rulesRef.current.turn());
    }

    if (
      playModeRef.current === 'ai' &&
      rulesRef.current.turn() !== playerColorRef.current
    ) {
      void triggerStockfishReply(updatedMoves);
    }
  };

  // Clear queued premove if user disables premoves; auto-fire queued premove once bot finishes moving
  useEffect(() => {
    if (user.premoveEnabled === false && premoveRef.current) {
      updatePremove(null);
      return;
    }
    if (
      aiThinking ||
      !inMatch ||
      playMode !== 'ai' ||
      isMatchOver ||
      viewPly !== moves.length ||
      !premoveRef.current
    ) {
      return;
    }
    if (rulesRef.current.turn() !== playerColorRef.current) {
      return;
    }

    const queued = premoveRef.current;
    updatePremove(null);
    if (isPremoveExecutable(rulesRef.current.fen(), queued)) {
      void handleMatchMove(queued.from, queued.to, queued.promotion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiThinking, inMatch, playMode, isMatchOver, fen, viewPly, moves.length, user.premoveEnabled]);

  const handleCoachHint = async () => {
    if (aiThinking || isMatchOver) return;
    setCoachMsg({
      title: t(user.locale, 'arenaHint'),
      body: es ? 'Calculando la mejor continuación con Stockfish 19…' : 'Calculating best continuation with Stockfish 19…',
    });
    try {
      await ensureEngineReady();
      const res = await stockfishService.analyze({
        fen: rulesRef.current.fen(),
        depth: 12,
        multiPV: 1,
        chess960: activeMatchVariantRef.current === 'chess960',
      });
      if (res.bestMove) {
        const bestSan = rulesRef.current.uciLineToSan(
          res.lines[0]?.pv ?? [res.bestMove],
          3,
        );
        setArrows([
          {
            from: res.bestMove.slice(0, 2),
            to: res.bestMove.slice(2, 4),
            color: 'var(--eq-brilliant)',
          },
        ]);
        setCoachMsg({
          title: es ? 'Pista de Stockfish 19' : 'Stockfish 19 hint',
          body: `${bestSan.join(' ')}${res.lines[0] ? ` (${formatEngineScore(res.lines[0].score)})` : ''}`,
          color: 'var(--eq-brilliant)',
          tierUsed: 'tier0-deterministic',
        });
        soundEngine.play('click');
      } else {
        setCoachMsg({
          title: es ? 'Pista no disponible' : 'Hint unavailable',
          body: es
            ? 'Stockfish 19 no devolvió una jugada para esta posición. Espera un instante y vuelve a pulsar Mejor jugada.'
            : 'Stockfish 19 did not return a move for this position. Wait a moment and select Best move to try again.',
          color: 'var(--text-warning)',
        });
      }
    } catch {
      const msg = es
        ? 'Stockfish 19 está terminando un cálculo o iniciando WebAssembly. Espera un segundo y vuelve a pulsar Mejor jugada.'
        : 'Stockfish 19 is finishing an evaluation or booting WebAssembly. Wait a moment and select Best move to retry.';
      setCoachMsg({
        title: es ? 'Pista no disponible ahora' : 'Hint unavailable right now',
        body: msg,
        color: 'var(--text-warning)',
      });
      pushToast(msg, 'info');
    }
  };

  const handleUndo = () => {
    if (aiThinking || moves.length === 0 || isMatchOver) return;
    const token = ++matchEvalTokenRef.current;
    updatePremove(null);

    const pliesToUndo =
      playMode === 'ai' && rulesRef.current.turn() === playerColor && moves.length >= 2
        ? 2
        : 1;
    for (let i = 0; i < pliesToUndo; i++) {
      rulesRef.current.undo();
    }
    const nextMoves = moves.slice(0, moves.length - pliesToUndo);
    const undoneFen = rulesRef.current.fen();

    // Immediately reset prevEvalRef & evalScore so subsequent move classification is never stale
    const prevRec = nextMoves[nextMoves.length - 1];
    const resetScore: EngineScore = prevRec
      ? { type: 'cp', value: prevRec.evalWhiteCp }
      : { type: 'cp', value: 15 };
    prevEvalRef.current = {
      score: resetScore,
      bestMove:
        nextMoves.length === 0 && matchStartFen === STARTING_FEN ? 'e2e4' : null,
      pv: nextMoves.length === 0 && matchStartFen === STARTING_FEN ? ['e2e4'] : [],
    };
    setEvalScore(resetScore);

    setMoves(nextMoves);
    setViewPly(nextMoves.length);
    setFen(undoneFen);
    setArrows([]);
    setBadge(null);
    soundEngine.play('click');

    // Refresh accurate bestMove & score in the background for the undone position
    if (coachEnabled && !rulesRef.current.getStatus().over) {
      void (async () => {
        try {
          await ensureEngineReady();
          if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
          const res = await stockfishService.analyze({
            fen: undoneFen,
            depth: 9,
            multiPV: 1,
            chess960: activeMatchVariantRef.current === 'chess960',
          });
          if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
          const refreshedScore = res.lines[0]?.score ?? resetScore;
          prevEvalRef.current = {
            score: refreshedScore,
            bestMove: res.bestMove,
            pv: res.lines[0]?.pv ?? [],
          };
          setEvalScore(refreshedScore);
        } catch {
          // Fallback resetScore already applied
        }
      })();
    }
  };

  // ==================== PUZZLE RUSH HANDLERS ====================
  const loadRushPuzzle = (queue: ExtendedPuzzle[], index: number) => {
    if (rushTimerRef.current) {
      clearTimeout(rushTimerRef.current);
      rushTimerRef.current = null;
    }
    const p = queue[index % queue.length];
    setRushStep(0);
    setRushBadge(null);

    if (p.setupMove) {
      const afterSetup = new ChessRules(p.fen);
      const applied = afterSetup.makeUciMove(p.setupMove);
      setRushSideToMove(applied ? afterSetup.turn() : new ChessRules(p.fen).turn());
      setRushFen(p.fen);
      setRushLastMove(null);
      setRushLocked(true);
      rushTimerRef.current = setTimeout(() => {
        if (applied) {
          setRushFen(afterSetup.fen());
          setRushLastMove({
            from: p.setupMove!.slice(0, 2),
            to: p.setupMove!.slice(2, 4),
          });
          soundEngine.play(applied.captured ? 'capture' : 'move');
        }
        setRushLocked(false);
        rushTimerRef.current = null;
      }, 280);
      return;
    }

    setRushSideToMove(new ChessRules(p.fen).turn());
    setRushFen(p.fen);
    setRushLastMove(null);
    setRushLocked(false);
  };

  const startRush = () => {
    let queue: ExtendedPuzzle[];
    if (rushBand === 'all') {
      queue = buildEscalatingRushQueue();
    } else {
      queue = [...PUZZLE_PACKS_BY_ID[rushBand].puzzles].sort((a, b) => a.rating - b.rating);
      void loadPuzzlePack(rushBand);
    }
    setRushQueue(queue);
    setRushScore(0);
    setRushLives(3);
    setRushTime(rushMode === '3min' ? 180 : rushMode === '5min' ? 300 : 0);
    setRushSummary(null);
    setRushRunning(true);
    loadRushPuzzle(queue, 0);
    soundEngine.play('success');
  };

  const endRush = (reason: string, finalScore: number) => {
    if (rushTimerRef.current) {
      clearTimeout(rushTimerRef.current);
      rushTimerRef.current = null;
    }
    setRushRunning(false);
    const isRecord = finalScore > user.puzzleRushBest;
    const xp = finalScore * 20;
    if (isRecord) {
      updateUser((prev) => ({ ...prev, puzzleRushBest: finalScore }));
    }
    if (xp > 0) {
      addXp(xp, 'Puzzle Rush');
    }
    soundEngine.play(isRecord ? 'victory' : 'click');
    setRushSummary({
      reason,
      score: finalScore,
      xp,
      isRecord,
      puzzleRating: user.puzzleRating ?? user.elo,
    });
  };

  const handleRushMove = (from: string, to: string, promo?: PromotionPiece) => {
    if (!rushRunning || rushLocked || rushQueue.length === 0) return;
    const p = rushQueue[rushScore % rushQueue.length];
    const uci = `${from}${to}${promo || ''}`;
    const expected = p.moves[rushStep];
    if (!expected) return;

    const probe = new ChessRules(rushFen);
    const playedInfo = probe.makeMove(from, to, promo);
    const isExactExpected =
      expected.length === 5
        ? uci === expected
        : uci === expected || uci.slice(0, 4) === expected;
    const isImmediateMate = Boolean(
      playedInfo && probe.getStatus().type === 'checkmate',
    );

    if (isExactExpected || isImmediateMate) {
      const r = new ChessRules(rushFen);
      if (isExactExpected) {
        r.makeUciMove(expected);
      } else {
        r.makeMove(from, to, promo);
      }
      setRushFen(r.fen());
      setRushLastMove({ from, to });
      setRushBadge({ square: to, symbol: '!', color: '#2f855a' });
      soundEngine.play('success');

      const nextStep = rushStep + 1;
      setRushStep(nextStep);

      if (!isImmediateMate && nextStep < p.moves.length) {
        setRushLocked(true);
        rushTimerRef.current = setTimeout(() => {
          const rep = p.moves[nextStep];
          r.makeUciMove(rep);
          setRushFen(r.fen());
          setRushLastMove({ from: rep.slice(0, 2), to: rep.slice(2, 4) });
          setRushBadge(null);
          setRushStep(nextStep + 1);
          setRushLocked(false);
          rushTimerRef.current = null;
        }, 320);
      } else {
        recordPuzzleResult(p.id, 0);
        updatePuzzleRating(p.rating, p.rd, true);
        const nextScore = rushScore + 1;
        setRushScore(nextScore);
        setRushLocked(true);
        rushTimerRef.current = setTimeout(() => {
          loadRushPuzzle(rushQueue, nextScore);
        }, 380);
      }
    } else {
      updatePuzzleRating(p.rating, p.rd, false);
      const nextLives = rushLives - 1;
      setRushLives(nextLives);
      setRushBadge({ square: to, symbol: '✗', color: '#d64545' });
      soundEngine.play('error');
      if (nextLives <= 0) {
        rushTimerRef.current = setTimeout(() => {
          endRush(t(localeRef.current, 'rushOutOfLives'), rushScore);
          rushTimerRef.current = null;
        }, 420);
      }
    }
  };

  // ==================== STOCKFISH LAB HANDLERS ====================
  const selectLabPly = (ply: number) => {
    setLabPly(ply);
    const targetFen = ply === 0 ? labStartFen : labMoves[ply - 1].fenAfter;
    setLabFen(targetFen);
    void runLabAnalysis(targetFen);

    if (ply > 0 && labMoves[ply - 1] && voiceVerbosityRef.current !== 'off') {
      const moveRec = labMoves[ply - 1];
      const startTurn = new ChessRules(labStartFen).turn();
      const moverColor: PieceColor =
        startTurn === 'w'
          ? (ply - 1) % 2 === 0
            ? 'w'
            : 'b'
          : (ply - 1) % 2 === 0
            ? 'b'
            : 'w';
      const reviewed = labReview?.plies[ply - 1];
      const explanation = reviewed
        ? localeRef.current === 'es'
          ? reviewed.explanationEs
          : reviewed.explanationEn
        : undefined;
      announceMoveSpeech({
        san: moveRec.san,
        color: moverColor,
        moveNumber: Math.ceil(ply / 2),
        coachingText: explanation,
      });
    }
  };

  const handleLabMove = (from: string, to: string, promo?: PromotionPiece) => {
    webSpeechEngine.unlock();
    const r = new ChessRules(labFen);
    const moverColor = r.turn();
    const moved = r.makeMove(from, to, promo);
    if (!moved) return;
    const inCheckNow = r.inCheck();
    soundEngine.play(inCheckNow ? 'check' : moved.captured ? 'capture' : 'move');
    resetLabReviewState();
    const truncated = labMoves.slice(0, labPly);
    const nextRec: AnalyzedMoveRecord = {
      ply: truncated.length + 1,
      san: moved.san,
      uci: moved.uci,
      fenAfter: r.fen(),
      evalWhiteCp: 0,
      scoreDisplay: '0.0',
    };
    const nextList = [...truncated, nextRec];
    setLabMoves(nextList);
    setLabPly(nextList.length);
    setLabFen(r.fen());
    void runLabAnalysis(r.fen());

    announceMoveSpeech({
      san: moved.san,
      color: moverColor,
      moveNumber: Math.ceil(nextList.length / 2),
      gameStatus: statusToSpokenGameStatus(r.getStatus(), inCheckNow),
    });
  };

  const handleLabUciMove = (uci: string) => {
    const clean = uci.trim().toLowerCase();
    if (clean.length < 4) return;
    const promo = clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined;
    handleLabMove(clean.slice(0, 2), clean.slice(2, 4), promo);
  };

  const handleLoadStudyGame = (game: StudyGameRecord) => {
    loadPgnIntoLab(game.pgn);
    pushToast(
      tf(user.locale, 'browserLoadedToast', {
        white: game.white,
        black: game.black,
      }),
      'info',
    );
  };

  const handleBranchStudyGame = (game: StudyGameRecord) => {
    const parser = new ChessRules();
    let targetFen = STARTING_FEN;
    if (parser.loadPgn(game.pgn)) {
      if (!parser.getStatus().over) {
        targetFen = parser.fen();
      } else {
        const startFen = extractPgnStartFen(game.pgn);
        const hist = parser.historyVerbose();
        const replay = new ChessRules(startFen);
        const branchPly = Math.min(12, Math.max(1, Math.floor(hist.length / 2)));
        for (let i = 0; i < branchPly && i < hist.length; i++) {
          replay.makeUciMove(hist[i].uci);
        }
        targetFen = replay.fen();
      }
    }
    setActiveTab('play');
    startMatch({
      startFen: targetFen,
      sourceLabel: `${game.white} vs ${game.black}`,
      unratedPractice: true,
      botId: selectedBot.id,
      playerColor: new ChessRules(targetFen).turn(),
      playModeOverride: 'ai',
    });
  };

  const handleLabImport = () => {
    const raw = labImportText.trim();
    if (!raw) return;
    // Detect FEN vs PGN
    if (raw.split('/').length === 8) {
      const r = new ChessRules();
      if (!r.loadFen(raw)) {
        pushToast(es ? 'FEN inválido' : 'Invalid FEN', 'error');
        return;
      }
      resetLabReviewState();
      labRulesRef.current = r;
      setLabStartFen(r.fen());
      setLabMoves([]);
      setLabPly(0);
      setLabFen(r.fen());
      setLabImportOpen(false);
      void runLabAnalysis(r.fen());
    } else {
      loadPgnIntoLab(raw);
      setLabImportOpen(false);
    }
  };

  const handleBranchFromLab = (ply: number) => {
    const targetFen = ply === 0 ? labStartFen : labMoves[ply - 1]?.fenAfter ?? labFen;
    setActiveTab('play');
    startMatch({
      startFen: targetFen,
      sourceLabel: tf(user.locale, 'branchSourceMove', { ply }),
      unratedPractice: true,
      botId: selectedBot.id,
      playerColor: new ChessRules(targetFen).turn(),
      playModeOverride: 'ai',
    });
  };

  const handleBranchFromMatch = (ply: number) => {
    const targetFen = ply === 0 ? matchStartFen : moves[ply - 1]?.fenAfter ?? fen;
    setActiveTab('play');
    startMatch({
      startFen: targetFen,
      sourceLabel: tf(user.locale, 'branchSourceMatch', { ply }),
      unratedPractice: true,
      botId: selectedBot.id,
      playerColor: new ChessRules(targetFen).turn(),
      playModeOverride: 'ai',
    });
  };

  // Derived board state for active match (supports custom matchStartFen & stepping through history!)
  const displayedFen =
    viewPly === 0 ? matchStartFen : moves[viewPly - 1]?.fenAfter ?? fen;
  const displayedLastMove =
    viewPly > 0 && moves[viewPly - 1]
      ? {
          from: moves[viewPly - 1].uci.slice(0, 2),
          to: moves[viewPly - 1].uci.slice(2, 4),
        }
      : null;

  const material = useMemo(
    () => new ChessRules(displayedFen).getMaterialBalance(),
    [displayedFen],
  );

  const matchStartTurn = useMemo(
    () => new ChessRules(matchStartFen).turn(),
    [matchStartFen],
  );

  const playerAccuracies = moves
    .filter((m, idx) => {
      const isW = matchStartTurn === 'w' ? idx % 2 === 0 : idx % 2 === 1;
      return (
        m.classification &&
        (playMode === 'friend' || (playerColor === 'w' ? isW : !isW))
      );
    })
    .map((m) => m.classification!.accuracy);
  const liveAccuracy = computeAverageAccuracy(playerAccuracies);

  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const liveTurn: PieceColor = useMemo(() => new ChessRules(fen).turn(), [fen]);

  const labBestArrow: BoardArrow[] = useMemo(() => {
    const topMove = labLines[0]?.pv[0];
    if (!topMove || topMove.length < 4) return [];
    return [{ from: topMove.slice(0, 2), to: topMove.slice(2, 4), color: '#2f855a' }];
  }, [labLines]);

  const labPositionStatus = useMemo(
    () => new ChessRules(labFen).getStatus(),
    [labFen],
  );

  const detectedLabOpening = useMemo(() => {
    if (labReview?.opening) return labReview.opening;
    if (labStartFen !== STARTING_FEN || labMoves.length === 0) return null;
    return identifyOpeningFromMoves(
      labMoves.map((m) => m.san),
      labMoves.map((m) => m.fenAfter),
    );
  }, [labReview, labStartFen, labMoves]);

  const labEvalGraphPoints = useMemo<EvalGraphPoint[]>(() => {
    if (labReview && labReview.plies.length > 0) {
      return labReview.plies.map((rp) => ({
        ply: rp.ply,
        evalWhiteCp: rp.evalWhiteCp,
        san: rp.san,
        scoreDisplay: rp.scoreDisplay,
        quality: rp.classification.quality,
        isTurningPoint: rp.isTurningPoint,
      }));
    }
    return labMoves.map((m) => ({
      ply: m.ply,
      evalWhiteCp: m.evalWhiteCp,
      san: m.san,
      scoreDisplay: m.scoreDisplay,
      quality: m.classification?.quality,
    }));
  }, [labReview, labMoves]);

  const selectedReviewedPly =
    labReview && labPly > 0 ? labReview.plies[labPly - 1] ?? null : null;

  const labSelectedLastMove =
    labPly > 0 && labMoves[labPly - 1]
      ? {
          from: labMoves[labPly - 1].uci.slice(0, 2),
          to: labMoves[labPly - 1].uci.slice(2, 4),
        }
      : null;

  const labSelectedBadge: SquareBadge | null =
    labPly > 0 && labMoves[labPly - 1]?.classification
      ? {
          square: labMoves[labPly - 1].uci.slice(2, 4),
          symbol: labMoves[labPly - 1].classification!.symbol,
          color: labMoves[labPly - 1].classification!.color,
        }
      : null;

  const arenaTabs: Array<{
    id: ArenaTab;
    elementId: string;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'play',
      elementId: 'arena-tab-play',
      label: es ? 'Jugar partida' : 'Play match',
      icon: <Swords size={15} aria-hidden="true" />,
    },
    {
      id: 'online',
      elementId: 'arena-tab-online',
      label: t(user.locale, 'arenaTabOnline'),
      icon: <Globe size={15} aria-hidden="true" />,
    },
    {
      id: 'rush',
      elementId: 'arena-tab-rush',
      label: t(user.locale, 'puzzleRush'),
      icon: <Flame size={15} aria-hidden="true" />,
    },
    {
      id: 'analysis',
      elementId: 'arena-tab-analysis',
      label: t(user.locale, 'analysisLab'),
      icon: <Microscope size={15} aria-hidden="true" />,
    },
  ];

  const activeTabElementId =
    arenaTabs.find((tab) => tab.id === activeTab)?.elementId ?? 'arena-tab-play';

  return (
    <div className="eq-stack-lg eq-animate-in">
      {/* Arena Header with Semantic H1 and Stockfish Status */}
      <div className="eq-stack-sm">
        <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 'clamp(1.35rem, 2.4vw, 1.75rem)', lineHeight: 1.2 }}>
              {t(user.locale, 'arenaTitle')}
            </h1>
            {!inMatch && !rushRunning && (
              <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                {t(user.locale, 'arenaSubtitle')}
              </p>
            )}
          </div>

          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {engineStatus === 'error' ? (
              <>
                <span className="eq-badge eq-badge--danger">
                  <AlertTriangle size={13} aria-hidden="true" />
                  {t(user.locale, 'stockfishError')}
                </span>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => {
                    void ensureEngineReady();
                    if (activeTab === 'analysis') {
                      void runLabAnalysis(labFen);
                    }
                  }}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {t(user.locale, 'engineRetry')}
                </button>
              </>
            ) : (
              <span className="eq-badge eq-badge--forest">
                <Cpu size={13} aria-hidden="true" />
                {engineStatus === 'ready'
                  ? t(user.locale, 'stockfishReady')
                  : engineStatus === 'loading'
                    ? t(user.locale, 'stockfishLoading')
                    : t(user.locale, 'engineIdle')}
              </span>
            )}
          </div>
        </div>

        {/* Sub-mode Pill Tablist */}
        <div
          className="eq-scroll-pills"
          role="tablist"
          aria-label={t(user.locale, 'arenaTitle')}
        >
          {arenaTabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={tab.elementId}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="arena-tabpanel"
                className={`eq-pill ${selected ? 'eq-pill--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div id="arena-tabpanel" role="tabpanel" aria-labelledby={activeTabElementId}>
        {/* ==================== TAB 1B: REAL-TIME ONLINE MULTIPLAYER (DURABLE OBJECTS) ==================== */}
        {activeTab === 'online' && (
          <OnlineArenaPanel
            initialRoomCode={pendingOnlineRoom}
            onReviewPgn={(pgn) => loadPgnIntoLab(pgn)}
          />
        )}

        {/* ==================== TAB 1: PLAY (CONFIGURATOR OR LIVE MATCH) ==================== */}
        {activeTab === 'play' && !inMatch && (
          <div className="eq-grid-12">
            {/* Editorial Match Configurator */}
            <div className="eq-col-7 eq-card" style={{ padding: 0, overflow: 'hidden' }}>
              {/* Top Deep Forest Hero Banner with Robotic Hand & Walnut Board */}
              <div style={{ position: 'relative', background: 'var(--bg-hero)' }}>
                <img
                  src={aiMatchImg}
                  alt={
                    es
                      ? 'Partida de ajedrez contra Stockfish 19 IA en tablero de nogal'
                      : 'Stockfish 19 AI chess match on a walnut board'
                  }
                  width={1344}
                  height={756}
                  decoding="async"
                  loading="lazy"
                  style={{
                    width: '100%',
                    height: 230,
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 14,
                    left: 14,
                    right: 14,
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <span
                    className="eq-badge"
                    style={{
                      background: 'rgba(22,41,33,0.82)',
                      color: '#ffffff',
                      backdropFilter: 'blur(6px)',
                    }}
                  >
                    {playMode === 'ai'
                      ? t(user.locale, 'playVsAi')
                      : t(user.locale, 'playVsFriend')}
                  </span>
                  <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      aria-pressed={playMode === 'ai'}
                      className={`eq-pill ${playMode === 'ai' ? 'eq-pill--active' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                      onClick={() => setPlayMode('ai')}
                    >
                      <Cpu size={13} aria-hidden="true" /> Stockfish 19
                    </button>
                    <button
                      type="button"
                      aria-pressed={playMode === 'friend'}
                      className={`eq-pill ${playMode === 'friend' ? 'eq-pill--active' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                      onClick={() => setPlayMode('friend')}
                    >
                      <Users size={13} aria-hidden="true" /> {es ? 'Amigo' : 'Friend'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Match Configuration Pills */}
              <div style={{ padding: 24 }} className="eq-stack">
                <div className="eq-row" style={{ gap: 8 }}>
                  <Sliders size={18} color="var(--text-accent)" aria-hidden="true" />
                  <h2 style={{ fontSize: '1.2rem' }}>{t(user.locale, 'adjustSetting')}</h2>
                </div>

                {playMode === 'ai' && (
                  <div className="eq-stack-sm">
                    {seasonalPackNames.length > 0 && (
                      <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span className="eq-badge eq-badge--gold">
                          <Sparkles size={12} aria-hidden="true" />
                          {t(user.locale, 'seasonalPackLabel')}
                        </span>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                          {tf(user.locale, 'seasonalActiveBanner', {
                            names: seasonalPackNames.join(', '),
                          })}
                        </span>
                      </div>
                    )}
                    <BotSelectorPanel
                      selectedBotId={selectedBot.id}
                      locale={user.locale}
                      extraBots={seasonalBots}
                      onSelectBot={(bot) => {
                        setSelectedBotId(bot.id);
                        setBotDialogue(pickBotDialogue(bot, 'opening', user.locale));
                      }}
                      onEnableBlindfoldVoice={handleEnableBlindfoldVoice}
                      blindfoldVoiceActive={
                        Boolean(user.blindfoldMode) && user.voiceVerbosity === 'blindfold'
                      }
                    />
                  </div>
                )}

                {/* Variant Selector: Standard / Chess960 */}
                <div className="eq-chess960-bar">
                  <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <div className="eq-stack-sm" style={{ gap: 6 }}>
                      <div className="eq-display-kicker">{t(user.locale, 'mmVariantLabel')}</div>
                      <div
                        className="eq-row"
                        style={{ gap: 8, flexWrap: 'wrap' }}
                        role="group"
                        aria-label={t(user.locale, 'mmVariantLabel')}
                      >
                        {(['standard', 'chess960'] as const).map((variantOption) => (
                          <button
                            key={variantOption}
                            type="button"
                            aria-pressed={playVariant === variantOption}
                            className={`eq-pill ${playVariant === variantOption ? 'eq-pill--active' : ''}`}
                            onClick={() => {
                              setPlayVariant(variantOption);
                              soundEngine.play('click');
                            }}
                          >
                            {variantOption === 'chess960' && (
                              <Shuffle size={13} aria-hidden="true" />
                            )}
                            {variantOption === 'chess960'
                              ? t(user.locale, 'mmVariantChess960')
                              : t(user.locale, 'mmVariantStandard')}
                          </button>
                        ))}
                      </div>
                    </div>

                    {playVariant === 'chess960' && (
                      <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span className="eq-badge eq-badge--gold eq-mono">
                          {tf(user.locale, 'chess960PositionId', { id: chess960Pos.id })}
                        </span>
                        <span
                          className="eq-badge eq-badge--forest eq-mono"
                          title={t(user.locale, 'chess960BackRank')}
                        >
                          {chess960Pos.backRank}
                        </span>
                        <button
                          type="button"
                          className="eq-btn eq-btn--outline eq-btn--sm"
                          onClick={() => {
                            setChess960Pos(generateChess960Position());
                            soundEngine.play('click');
                          }}
                        >
                          <Shuffle size={13} aria-hidden="true" />
                          {t(user.locale, 'chess960NewPosition')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                    {t(user.locale, 'arenaTimeControlLabel')}
                  </div>
                  <div className="eq-wrap-pills">
                    {TIME_CONTROLS.map((tc) => (
                      <button
                        key={tc.id}
                        type="button"
                        aria-pressed={timeControl.id === tc.id}
                        className={`eq-pill ${timeControl.id === tc.id ? 'eq-pill--active' : ''}`}
                        onClick={() => {
                          setTimeControl(tc);
                          soundEngine.play('click');
                        }}
                      >
                        <Clock size={14} aria-hidden="true" />
                        {tc.id === '0+0' ? t(user.locale, 'unlimited') : tc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {playMode === 'ai' ? (
                  <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                    <div>
                      <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                        {t(user.locale, 'arenaColorLabel')}
                      </div>
                      <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {(['w', 'b', 'random'] as const).map((side) => (
                          <button
                            key={side}
                            type="button"
                            aria-pressed={sidePref === side}
                            className={`eq-pill ${sidePref === side ? 'eq-pill--active' : ''}`}
                            onClick={() => setSidePref(side)}
                          >
                            {side === 'w'
                              ? t(user.locale, 'white')
                              : side === 'b'
                                ? t(user.locale, 'black')
                                : t(user.locale, 'random')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="eq-stack-sm" style={{ gap: 8, paddingTop: 12 }}>
                      <label className="eq-switch">
                        <input
                          type="checkbox"
                          checked={coachEnabled}
                          onChange={(e) => setCoachEnabled(e.target.checked)}
                        />
                        <span className="eq-switch-track" aria-hidden="true" />
                        <span>
                          {es ? 'Evaluación del entrenador en vivo' : 'Live Stockfish coach'}
                        </span>
                      </label>
                      <label
                        className="eq-switch"
                        title={t(user.locale, 'premoveTooltip')}
                      >
                        <input
                          type="checkbox"
                          checked={user.premoveEnabled !== false}
                          onChange={(e) => setPremoveEnabled(e.target.checked)}
                        />
                        <span className="eq-switch-track" aria-hidden="true" />
                        <span>{t(user.locale, 'premoveLabel')}</span>
                      </label>
                      <label className="eq-switch">
                        <input
                          type="checkbox"
                          checked={Boolean(user.blindfoldMode)}
                          onChange={(e) => setBlindfoldMode(e.target.checked)}
                        />
                        <span className="eq-switch-track" aria-hidden="true" />
                        <span>{t(user.locale, 'blindfoldModeLabel')}</span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="eq-switch">
                    <input
                      type="checkbox"
                      checked={autoFlipFriend}
                      onChange={(e) => setAutoFlipFriend(e.target.checked)}
                    />
                    <span className="eq-switch-track" aria-hidden="true" />
                    <span>
                      {es
                        ? 'Girar tablero automáticamente en cada turno'
                        : 'Auto-flip board after each turn'}
                    </span>
                  </label>
                )}

                {/* Deep Forest Bottom CTA Block */}
                <div className="eq-card eq-card--forest" style={{ padding: 20, marginTop: 6 }}>
                  <p
                    style={{
                      fontSize: '0.86rem',
                      color: 'var(--text-on-hero-muted)',
                      marginBottom: 14,
                    }}
                  >
                    {es
                      ? 'Domina el ajedrez más rápido con Stockfish 19 WebAssembly ejecutándose directamente en tu navegador, sin servidores ni latencia.'
                      : 'Master chess faster with Stockfish 19 WebAssembly running directly on your device with zero servers and instant tactical feedback.'}
                  </p>
                  <button
                    id="arena-start-match-btn"
                    type="button"
                    className="eq-btn eq-btn--hero-outline"
                    onClick={() => startMatch()}
                  >
                    <span>
                      {playMode === 'ai'
                        ? tf(user.locale, 'botsPlayVs', { name: selectedBot.name })
                        : t(user.locale, 'playTheGame')}
                    </span>
                    <ArrowRight size={19} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Quick Tips & Modes */}
            <div className="eq-col-5 eq-stack">
              <div className="eq-card eq-stack-sm">
                <span className="eq-badge eq-badge--forest" style={{ alignSelf: 'flex-start' }}>
                  Stockfish 19 NNUE
                </span>
                <h2 style={{ fontSize: '1.15rem' }}>
                  {es ? 'Análisis profesional en tu dispositivo' : 'Pro engine on-device'}
                </h2>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    fontSize: '0.85rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                  }}
                >
                  <li>
                    {es
                      ? 'Clasificación real de jugadas (!!, !, ✓, ?!, ?, ??) basada en pérdida de centipeones.'
                      : 'Real move classification (!!, !, ✓, ?!, ?, ??) computed from centipawn and win-% delta.'}
                  </li>
                  <li>
                    {es
                      ? 'Arrastra piezas o haz clic; selector completo de coronación (D, T, A, C).'
                      : 'Smooth drag-and-drop or click-to-move with full pawn promotion picker.'}
                  </li>
                  <li>
                    {es
                      ? 'Cada partida se guarda automáticamente para revisarla en el Laboratorio Stockfish.'
                      : 'Every match archives locally so you can re-open and analyze with MultiPV anytime.'}
                  </li>
                </ul>
              </div>

              <div className="eq-card eq-card--subtle eq-stack-sm">
                <h2 style={{ fontSize: '1rem' }}>
                  {es ? '¿Buscas un calentamiento táctico rápido?' : 'Want a fast tactical warmup?'}
                </h2>
                <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  {es
                    ? `Récord actual en Puzzle Rush: ${user.puzzleRushBest}.`
                    : `Current Puzzle Rush personal best: ${user.puzzleRushBest}.`}
                </p>
                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setActiveTab('rush')}
                >
                  <Flame size={15} aria-hidden="true" />
                  {t(user.locale, 'puzzleRush')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== ACTIVE LIVE MATCH STAGE ==================== */}
        {activeTab === 'play' && inMatch && (
          <div className="eq-stack">
            {branchContext && (
              <div className="eq-branch-banner" role="region" aria-label={t(user.locale, 'branchBannerTitle')}>
                <div className="eq-row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
                  <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className="eq-badge eq-badge--forest">
                      <GitBranch size={13} aria-hidden="true" />
                      {t(user.locale, 'branchBannerTitle')}
                    </span>
                    <strong style={{ fontSize: '0.88rem' }}>{branchContext.sourceLabel}</strong>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {t(user.locale, 'branchUnratedNote')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm"
                    onClick={exitToMatchSetup}
                  >
                    {t(user.locale, 'branchExitPractice')}
                  </button>
                </div>

                <div className="eq-branch-banner-actions">
                  <span className="eq-display-kicker">{t(user.locale, 'branchChooseSide')}:</span>
                  {(['w', 'b'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      aria-pressed={playerColor === side}
                      className={`eq-pill ${playerColor === side ? 'eq-pill--active' : ''}`}
                      onClick={() =>
                        startMatch({
                          startFen: branchContext.startFen,
                          sourceLabel: branchContext.sourceLabel,
                          unratedPractice: branchContext.unratedPractice,
                          botId: selectedBot.id,
                          playerColor: side,
                          playModeOverride: 'ai',
                        })
                      }
                    >
                      {side === 'w' ? t(user.locale, 'white') : t(user.locale, 'black')}
                    </button>
                  ))}
                  <label htmlFor={branchBotSelectId} className="eq-sr-only">
                    {t(user.locale, 'botsBranchOpponentLabel')}
                  </label>
                  <select
                    id={branchBotSelectId}
                    className="eq-input eq-branch-bot-select"
                    value={selectedBot.id}
                    onChange={(e) => {
                      const nextBotId = e.target.value;
                      setSelectedBotId(nextBotId);
                      startMatch({
                        startFen: branchContext.startFen,
                        sourceLabel: branchContext.sourceLabel,
                        unratedPractice: branchContext.unratedPractice,
                        botId: nextBotId,
                        playerColor,
                        playModeOverride: 'ai',
                      });
                    }}
                  >
                    {allAvailableBots.map((bot) => (
                      <option key={bot.id} value={bot.id}>
                        {bot.name} ({bot.estimatedElo})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="eq-btn eq-btn--coral eq-btn--sm"
                    onClick={() =>
                      startMatch({
                        startFen: branchContext.startFen,
                        sourceLabel: branchContext.sourceLabel,
                        unratedPractice: branchContext.unratedPractice,
                        botId: selectedBot.id,
                        playerColor,
                        playModeOverride: 'ai',
                      })
                    }
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {t(user.locale, 'branchRetryFromPoint')}
                  </button>
                </div>
              </div>
            )}

            <div className="eq-grid-12">
              {/* Board + Player Bars + Golden Clock Pills */}
              <div className="eq-col-7">
                <div style={{ maxWidth: 560, margin: '0 auto' }} className="eq-stack-sm">
                  {/* Persistent Post-Game Action Bar (remains visible after closing Game Over dialog) */}
                  {finishedMatch && (
                    <section
                      className="eq-postgame-bar"
                      aria-label={t(user.locale, 'postGameSummaryAria')}
                    >
                      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <span
                            className={`eq-badge ${
                              finishedMatch.result === 'win'
                                ? 'eq-badge--forest'
                                : finishedMatch.result === 'draw'
                                  ? 'eq-badge--gold'
                                  : 'eq-badge--danger'
                            }`}
                          >
                            {finishedMatch.result === 'win'
                              ? t(user.locale, 'matchResultVictory')
                              : finishedMatch.result === 'draw'
                                ? t(user.locale, 'matchResultDraw')
                                : t(user.locale, 'matchResultDefeat')}
                          </span>
                          <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                            {finishedMatch.termination}
                          </strong>
                        </div>
                        <div
                          className="eq-row eq-mono"
                          style={{ gap: 10, fontSize: '0.78rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                        >
                          <span
                            style={{
                              color: finishedMatch.unrated
                                ? 'var(--text-muted)'
                                : finishedMatch.eloDelta >= 0
                                  ? 'var(--text-accent)'
                                  : 'var(--text-danger)',
                            }}
                          >
                            {finishedMatch.unrated
                              ? '0 Elo'
                              : `${finishedMatch.eloDelta >= 0 ? '+' : ''}${finishedMatch.eloDelta} Elo`}
                          </span>
                          <span style={{ color: 'var(--text-gold)' }}>+{finishedMatch.xpEarned} XP</span>
                        </div>
                      </div>

                      <div className="eq-postgame-actions">
                        <button
                          type="button"
                          className="eq-btn eq-btn--primary eq-btn--sm"
                          onClick={handleRematch}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          {branchContext
                            ? t(user.locale, 'branchRetryFromPoint')
                            : t(user.locale, 'rematchLabel')}
                        </button>
                        <button
                          type="button"
                          className="eq-btn eq-btn--outline eq-btn--sm"
                          onClick={() => {
                            const pgn = finishedMatch.pgn;
                            const savedMoves = moves;
                            setGameOverModalOpen(false);
                            loadPgnIntoLab(pgn, savedMoves);
                          }}
                        >
                          <Microscope size={14} aria-hidden="true" />
                          {t(user.locale, 'reviewGame')}
                        </button>
                        <button
                          type="button"
                          className="eq-btn eq-btn--outline eq-btn--sm"
                          onClick={exitToMatchSetup}
                        >
                          <Sliders size={14} aria-hidden="true" />
                          {t(user.locale, 'changeOpponentLabel')}
                        </button>
                      </div>
                    </section>
                  )}

                  {/* Active Chess960 Position Badge */}
                  {activeMatchVariant === 'chess960' && activeChess960Id !== null && (
                    <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--gold">
                        <Shuffle size={12} aria-hidden="true" />
                        {t(user.locale, 'chess960Label')}
                      </span>
                      <span className="eq-badge eq-badge--forest eq-mono">
                        {tf(user.locale, 'chess960PositionId', { id: activeChess960Id })}
                      </span>
                    </div>
                  )}

                  {/* Compact Historical Bot Dialogue Ribbon (avoids duplicating PlayerStrip avatar/name/Elo) */}
                  {playMode === 'ai' && (
                    <div className="eq-bot-match-banner">
                      <p className="eq-bot-dialogue-inline" aria-live="polite" style={{ flex: '1 1 180px', minWidth: 0 }}>
                        “{botDialogue}”
                      </p>
                      <div className="eq-row" style={{ gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
                        {botLastFromBook && (
                          <span className="eq-badge eq-badge--gold" style={{ fontSize: '0.7rem' }}>
                            {t(user.locale, 'botsBookMoveBadge')}
                          </span>
                        )}
                        {selectedBot.supportsBlindfold && (
                          <button
                            type="button"
                            className={`eq-pill ${
                              user.blindfoldMode && user.voiceVerbosity === 'blindfold'
                                ? 'eq-pill--active'
                                : ''
                            }`}
                            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                            onClick={handleEnableBlindfoldVoice}
                          >
                            <EyeOff size={12} aria-hidden="true" />
                            {user.blindfoldMode && user.voiceVerbosity === 'blindfold'
                              ? t(user.locale, 'botsBlindfoldVoiceActive')
                              : t(user.locale, 'botsEnableBlindfoldVoice')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Blindfold Active Indicator */}
                  {user.blindfoldMode && (
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--gold">
                        <EyeOff size={13} aria-hidden="true" />
                        {t(user.locale, 'blindfoldBoardActive')}
                      </span>
                      <button
                        type="button"
                        className="eq-btn eq-btn--ghost eq-btn--sm"
                        onClick={() => setBlindfoldMode(false)}
                      >
                        <Eye size={13} aria-hidden="true" />
                        {t(user.locale, 'blindfoldToggleOff')}
                      </button>
                    </div>
                  )}

                  {/* Mobile Eval Bar */}
                  {coachEnabled && (
                    <div className="eq-board-stage-eval-mobile">
                      <EvalBar score={evalScore} orientation={orientation} variant="horizontal" />
                    </div>
                  )}

                  {/* Top Player Bar */}
                  <PlayerStrip
                    name={
                      topColor === playerColor
                        ? user.name
                        : playMode === 'ai'
                          ? selectedBot.name
                          : topColor === 'w'
                            ? t(user.locale, 'white')
                            : t(user.locale, 'black')
                    }
                    avatarText={
                      topColor !== playerColor && playMode === 'ai'
                        ? selectedBot.initials
                        : undefined
                    }
                    avatarColor={topColor}
                    rating={
                      topColor === playerColor
                        ? `Elo ${user.elo}`
                        : playMode === 'ai'
                          ? selectedBot.estimatedElo
                          : null
                    }
                    subtitle={
                      aiThinking && liveTurn === topColor
                        ? t(user.locale, 'botsThinking')
                        : topColor === 'w'
                          ? t(user.locale, 'white')
                          : t(user.locale, 'black')
                    }
                    captured={topColor === 'w' ? material.whiteCaptured : material.blackCaptured}
                    advantage={
                      topColor === 'w'
                        ? material.whiteAdvantage
                        : -material.whiteAdvantage
                    }
                    clockSeconds={
                      timeControl.baseSeconds > 0
                        ? topColor === 'w'
                          ? whiteSec
                          : blackSec
                        : null
                    }
                    isTurn={liveTurn === topColor && !isMatchOver}
                  />

                  {/* Eval + Board Row */}
                  <div className="eq-board-stage">
                    {coachEnabled && (
                      <div className="eq-board-stage-eval-desktop">
                        <EvalBar score={evalScore} orientation={orientation} variant="vertical" />
                      </div>
                    )}
                    <div
                      className={user.blindfoldMode ? 'eq-board--blindfold' : undefined}
                      style={{ flex: 1, minWidth: 0 }}
                    >
                      <ChessBoard
                        fen={displayedFen}
                        orientation={orientation}
                        allowedColor={playMode === 'ai' ? playerColor : 'both'}
                        interactive={!aiThinking && !isMatchOver && viewPly === moves.length}
                        premoveEnabled={
                          playMode === 'ai' &&
                          user.premoveEnabled !== false &&
                          !isMatchOver &&
                          viewPly === moves.length
                        }
                        premoveColor={playMode === 'ai' ? playerColor : undefined}
                        premove={premove}
                        onPremoveChange={updatePremove}
                        boardTheme={user.boardTheme}
                        showCoordinates={user.showCoordinates}
                        lastMove={displayedLastMove}
                        arrows={arrows}
                        badge={viewPly === moves.length ? badge : null}
                        locale={user.locale}
                        onMove={(from, to, promo) => void handleMatchMove(from, to, promo)}
                      />
                    </div>
                  </div>

                  {/* Bottom Player Bar */}
                  <PlayerStrip
                    name={
                      bottomColor === playerColor
                        ? user.name
                        : playMode === 'ai'
                          ? selectedBot.name
                          : bottomColor === 'w'
                            ? t(user.locale, 'white')
                            : t(user.locale, 'black')
                    }
                    avatarText={
                      bottomColor !== playerColor && playMode === 'ai'
                        ? selectedBot.initials
                        : undefined
                    }
                    avatarColor={bottomColor}
                    rating={
                      bottomColor === playerColor
                        ? `Elo ${user.elo}`
                        : playMode === 'ai'
                          ? selectedBot.estimatedElo
                          : null
                    }
                    subtitle={
                      aiThinking && liveTurn === bottomColor
                        ? t(user.locale, 'botsThinking')
                        : bottomColor === 'w'
                          ? t(user.locale, 'white')
                          : t(user.locale, 'black')
                    }
                    captured={
                      bottomColor === 'w' ? material.whiteCaptured : material.blackCaptured
                    }
                    advantage={
                      bottomColor === 'w'
                        ? material.whiteAdvantage
                        : -material.whiteAdvantage
                    }
                    clockSeconds={
                      timeControl.baseSeconds > 0
                        ? bottomColor === 'w'
                          ? whiteSec
                          : blackSec
                        : null
                    }
                    isTurn={liveTurn === bottomColor && !isMatchOver}
                  />
                </div>
              </div>

              {/* Right Sidebar: Coach Nova + Action Controls + SAN History */}
              <div className="eq-col-5 eq-stack">
                <div className="eq-card eq-stack">
                  <div className="eq-row-between">
                    <div>
                      <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <div className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                          Coach Nova · Stockfish 19
                        </div>
                        {coachMsg.tierUsed && (
                          <span
                            className={`eq-badge ${
                              coachMsg.tierUsed === 'tier0-deterministic'
                                ? 'eq-badge--forest'
                                : 'eq-badge--gold'
                            }`}
                            style={{ fontSize: '0.66rem', padding: '2px 7px' }}
                          >
                            {coachMsg.tierUsed === 'tier0-deterministic'
                              ? t(user.locale, 'coachTier0Badge')
                              : t(user.locale, 'coachTier1Badge')}
                          </span>
                        )}
                      </div>
                      <h2 style={{ fontWeight: 700, fontSize: '1.02rem', marginTop: 2 }}>
                        {coachMsg.title}
                      </h2>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="eq-display-kicker">{t(user.locale, 'accuracy')}</div>
                      <div
                        className="eq-mono"
                        style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-accent)' }}
                      >
                        {playerAccuracies.length > 0 ? `${liveAccuracy}%` : '--%'}
                      </div>
                    </div>
                  </div>

                  <div
                    className="eq-card eq-card--subtle"
                    role="status"
                    aria-live="polite"
                    style={{
                      padding: 14,
                      fontSize: '0.88rem',
                      borderLeft: coachMsg.color ? `4px solid ${coachMsg.color}` : undefined,
                    }}
                  >
                    {coachMsg.body}
                  </div>

                  {premove && (
                    <button
                      type="button"
                      className="eq-badge eq-badge--coral"
                      style={{ cursor: 'pointer', border: 0, alignSelf: 'flex-start' }}
                      onClick={() => updatePremove(null)}
                    >
                      {t(user.locale, 'premoveQueuedStatus')}
                    </button>
                  )}

                  {/* Secondary Match Options (Progressive Disclosure Drawer) */}
                  <details className="eq-disclosure">
                    <summary>
                      <span className="eq-disclosure-summary-main">
                        <Sliders size={15} color="var(--text-accent)" aria-hidden="true" />
                        <span>{t(user.locale, 'matchOptionsLabel')}</span>
                      </span>
                      <span className="eq-row" style={{ gap: 6, flexShrink: 0 }}>
                        {user.blindfoldMode && (
                          <span className="eq-badge eq-badge--gold">
                            {t(user.locale, 'blindfoldToggleOn')}
                          </span>
                        )}
                        {(user.voiceVerbosity ?? 'off') !== 'off' && (
                          <span className="eq-badge eq-badge--forest">
                            {t(
                              user.locale,
                              VOICE_MODES.find((o) => o.value === user.voiceVerbosity)?.labelKey ??
                                'voiceMoves',
                            )}
                          </span>
                        )}
                      </span>
                    </summary>
                    <div className="eq-disclosure-body">
                      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span
                          className="eq-row"
                          style={{
                            gap: 6,
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {(user.voiceVerbosity ?? 'off') === 'off' ? (
                            <VolumeX size={14} aria-hidden="true" />
                          ) : (
                            <Volume2 size={14} color="var(--text-accent)" aria-hidden="true" />
                          )}
                          {t(user.locale, 'voiceVerbosityLabel')}
                        </span>
                        <button
                          type="button"
                          aria-pressed={Boolean(user.blindfoldMode)}
                          className={`eq-pill ${user.blindfoldMode ? 'eq-pill--forest' : ''}`}
                          style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                          onClick={() => setBlindfoldMode(!user.blindfoldMode)}
                        >
                          <EyeOff size={13} aria-hidden="true" />
                          {user.blindfoldMode
                            ? t(user.locale, 'blindfoldToggleOn')
                            : t(user.locale, 'blindfoldToggleOff')}
                        </button>
                      </div>
                      <div
                        className="eq-row"
                        style={{ gap: 6, flexWrap: 'wrap' }}
                        role="group"
                        aria-label={t(user.locale, 'voiceVerbosityLabel')}
                      >
                        {VOICE_MODES.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={(user.voiceVerbosity ?? 'off') === opt.value}
                            className={`eq-pill ${
                              (user.voiceVerbosity ?? 'off') === opt.value ? 'eq-pill--forest' : ''
                            }`}
                            style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                            onClick={() => setVoiceVerbosity(opt.value)}
                          >
                            {t(user.locale, opt.labelKey)}
                          </button>
                        ))}
                      </div>

                      {playMode === 'ai' && (
                        <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            aria-pressed={user.premoveEnabled !== false}
                            title={t(user.locale, 'premoveTooltip')}
                            className={`eq-pill ${user.premoveEnabled !== false ? 'eq-pill--forest' : ''}`}
                            style={{ padding: '4px 12px', fontSize: '0.76rem' }}
                            onClick={() => setPremoveEnabled(!(user.premoveEnabled !== false))}
                          >
                            <Zap size={13} aria-hidden="true" />
                            {user.premoveEnabled !== false
                              ? t(user.locale, 'premoveEnabled')
                              : t(user.locale, 'premoveDisabled')}
                          </button>
                        </div>
                      )}
                    </div>
                  </details>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                    <button
                      type="button"
                      id="arena-hint-btn"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      disabled={aiThinking || isMatchOver}
                      onClick={() => void handleCoachHint()}
                    >
                      <Lightbulb size={15} aria-hidden="true" /> {t(user.locale, 'bestMove')}
                    </button>
                    <button
                      type="button"
                      id="arena-undo-btn"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      disabled={aiThinking || moves.length === 0 || isMatchOver}
                      onClick={handleUndo}
                    >
                      <Undo2 size={15} aria-hidden="true" /> {t(user.locale, 'undo')}
                    </button>
                    <button
                      type="button"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                    >
                      <RefreshCw size={15} aria-hidden="true" /> {t(user.locale, 'flipBoard')}
                    </button>
                    <button
                      type="button"
                      className="eq-btn eq-btn--danger eq-btn--sm"
                      disabled={isMatchOver}
                      onClick={() => setConfirmMatchAction('resign')}
                    >
                      <Flag size={15} aria-hidden="true" /> {t(user.locale, 'resign')}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm eq-btn--full"
                    onClick={() => {
                      if (!isMatchOver && moves.length > 0) {
                        setConfirmMatchAction('new_game');
                      } else {
                        exitToMatchSetup();
                      }
                    }}
                  >
                    <Sliders size={14} aria-hidden="true" />{' '}
                    {isMatchOver
                      ? t(user.locale, 'newMatchSetup')
                      : moves.length === 0
                        ? t(user.locale, 'backToMatchSetup')
                        : t(user.locale, 'matchSetupNewGame')}
                  </button>
                </div>

                <MoveHistoryPanel
                  moves={moves}
                  activePly={viewPly}
                  locale={user.locale}
                  onSelectPly={setViewPly}
                  onCopyPgn={() => copyText(rulesRef.current.pgn(), 'PGN')}
                  onCopyFen={() => copyText(displayedFen, 'FEN')}
                  onBranchFromPly={handleBranchFromMatch}
                />
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: PUZZLE RUSH ==================== */}
        {activeTab === 'rush' && !rushRunning && (() => {
          const rushModeLabel =
            rushMode === '3min'
              ? t(user.locale, 'rushMode3Min')
              : rushMode === '5min'
                ? t(user.locale, 'rushMode5Min')
                : t(user.locale, 'rushModeSurvival');
          const queueSize =
            rushBand === 'all' ? 84 : PUZZLE_PACKS_BY_ID[rushBand].puzzles.length;

          return (
            <div
              className="eq-card eq-card--forest"
              style={{ maxWidth: 660, margin: '0 auto', padding: 30, textAlign: 'center' }}
            >
              <div className="eq-stack" style={{ alignItems: 'center' }}>
                <div
                  style={{
                    width: 66,
                    height: 66,
                    borderRadius: 20,
                    background: 'var(--accent-coral)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 10px 24px rgba(240, 146, 125, 0.35)',
                  }}
                >
                  <Flame size={34} color="var(--text-on-coral)" aria-hidden="true" />
                </div>
                <h2 style={{ fontSize: '1.85rem' }}>{t(user.locale, 'puzzleRush')}</h2>
                <p style={{ fontSize: '0.92rem', color: 'var(--text-on-hero-muted)', maxWidth: 460, margin: 0 }}>
                  {t(user.locale, 'rushDesc')}
                </p>

                {/* Rush Mode Selector: 3 min / 5 min / Survival */}
                <div className="eq-stack-sm" style={{ width: '100%', alignItems: 'center', gap: 8 }}>
                  <span
                    className="eq-display-kicker"
                    style={{ color: 'var(--text-on-hero-muted)' }}
                  >
                    {t(user.locale, 'rushModeLabel')}
                  </span>
                  <div
                    className="eq-row"
                    style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}
                    role="group"
                    aria-label={t(user.locale, 'rushModeLabel')}
                  >
                    {(
                      [
                        { id: '3min', label: t(user.locale, 'rushMode3Min'), icon: <Clock size={14} aria-hidden="true" /> },
                        { id: '5min', label: t(user.locale, 'rushMode5Min'), icon: <Clock size={14} aria-hidden="true" /> },
                        { id: 'survival', label: t(user.locale, 'rushModeSurvival'), icon: <InfinityIcon size={14} aria-hidden="true" /> },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={rushMode === opt.id}
                        className={`eq-pill ${rushMode === opt.id ? 'eq-pill--active' : ''}`}
                        onClick={() => {
                          setRushMode(opt.id);
                          soundEngine.play('click');
                        }}
                      >
                        {opt.icon}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  {rushMode === 'survival' && (
                    <span style={{ fontSize: '0.78rem', color: 'var(--eq-gold-400)', fontWeight: 600 }}>
                      {t(user.locale, 'rushModeSurvivalDesc')}
                    </span>
                  )}
                </div>

                {/* Puzzle Band Selector */}
                <div className="eq-stack-sm" style={{ width: '100%', alignItems: 'center', gap: 8 }}>
                  <span
                    className="eq-display-kicker"
                    style={{ color: 'var(--text-on-hero-muted)' }}
                  >
                    {t(user.locale, 'rushBandLabel')}
                  </span>
                  <div
                    className="eq-row"
                    style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}
                    role="group"
                    aria-label={t(user.locale, 'rushBandLabel')}
                  >
                    {RUSH_BAND_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={rushBand === opt.id}
                        className={`eq-pill ${rushBand === opt.id ? 'eq-pill--active' : ''}`}
                        style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                        onClick={() => {
                          setRushBand(opt.id);
                          soundEngine.play('click');
                        }}
                      >
                        {t(user.locale, opt.labelKey)}
                      </button>
                    ))}
                  </div>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-on-hero-muted)' }}>
                    {tf(user.locale, 'rushPackCount', { count: queueSize })}
                  </span>
                </div>

                <div className="eq-row" style={{ gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <div
                    style={{
                      padding: '12px 22px',
                      borderRadius: 18,
                      background: 'rgba(255,255,255,0.1)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.7rem',
                        opacity: 0.82,
                        textTransform: 'uppercase',
                        fontWeight: 700,
                      }}
                    >
                      {t(user.locale, 'arenaRushBest')}
                    </div>
                    <div
                      className="eq-mono"
                      style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--eq-gold-400)' }}
                    >
                      {user.puzzleRushBest}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: '12px 22px',
                      borderRadius: 18,
                      background: 'rgba(255,255,255,0.1)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.7rem',
                        opacity: 0.82,
                        textTransform: 'uppercase',
                        fontWeight: 700,
                      }}
                    >
                      {t(user.locale, 'puzzleRatingLabel')}
                    </div>
                    <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 700 }}>
                      {user.puzzleRating ?? user.elo}
                    </div>
                  </div>
                </div>

                <button
                  id="start-puzzle-rush-btn"
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--lg"
                  style={{ width: '100%', maxWidth: 300, marginTop: 6 }}
                  onClick={startRush}
                >
                  {tf(user.locale, 'rushStartMode', { mode: rushModeLabel })}{' '}
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })()}

        {activeTab === 'rush' && rushRunning && rushQueue.length > 0 && (() => {
          const curP = rushQueue[rushScore % rushQueue.length];
          return (
            <div className="eq-grid-12">
              <div className="eq-col-7">
                <div className="eq-board-stage">
                  <div style={{ flex: 1 }}>
                    <ChessBoard
                      fen={rushFen}
                      orientation={rushSideToMove}
                      allowedColor={rushSideToMove}
                      interactive={!rushLocked}
                      boardTheme={user.boardTheme}
                      showCoordinates={user.showCoordinates}
                      lastMove={rushLastMove}
                      badge={rushBadge}
                      locale={user.locale}
                      onMove={handleRushMove}
                    />
                  </div>
                </div>
              </div>

              <div className="eq-col-5 eq-card eq-stack">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                    <div className="eq-display-kicker">{t(user.locale, 'arenaRushTimeLeft')}</div>
                    <div
                      className="eq-mono"
                      style={{
                        fontSize: '1.3rem',
                        fontWeight: 700,
                        color:
                          rushMode === 'survival'
                            ? 'var(--text-accent)'
                            : rushTime <= 20
                              ? 'var(--text-danger)'
                              : 'var(--text-gold)',
                      }}
                    >
                      {rushMode === 'survival'
                        ? '∞'
                        : formatClock(rushTime)}
                    </div>
                  </div>
                  <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                    <div className="eq-display-kicker">{t(user.locale, 'arenaRushScore')}</div>
                    <div
                      className="eq-mono"
                      style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--text-accent)' }}
                    >
                      {rushScore}
                    </div>
                  </div>
                  <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                    <div className="eq-display-kicker">{t(user.locale, 'rushLivesLabel')}</div>
                    <div
                      className="eq-row"
                      style={{ justifyContent: 'center', gap: 3, marginTop: 4 }}
                      aria-label={tf(user.locale, 'rushLivesAria', { lives: rushLives })}
                    >
                      {[0, 1, 2].map((i) => (
                        <Heart
                          key={i}
                          size={16}
                          aria-hidden="true"
                          fill={i < rushLives ? 'var(--eq-blunder)' : 'none'}
                          color={i < rushLives ? 'var(--eq-blunder)' : 'var(--text-muted)'}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div
                  className="eq-card eq-card--subtle"
                  role="status"
                  aria-live="polite"
                  style={{ padding: 16 }}
                >
                  <div className="eq-row-between" style={{ marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                    <span className="eq-badge eq-badge--coral">
                      {rushSideToMove === 'w'
                        ? t(user.locale, 'rushWhiteToMove')
                        : t(user.locale, 'rushBlackToMove')}
                    </span>
                    <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--forest eq-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {t(user.locale, 'puzzleRatingLabel')}: {user.puzzleRating ?? user.elo}
                      </span>
                      <span className="eq-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {tf(user.locale, 'botsEloBadge', { elo: curP.rating })}
                      </span>
                    </div>
                  </div>
                  <h2 style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                    {t(user.locale, 'rushFindTactic')}
                  </h2>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--full"
                  onClick={() => endRush(t(user.locale, 'rushSessionEnded'), rushScore)}
                >
                  {t(user.locale, 'rushFinishSprint')}
                </button>
              </div>
            </div>
          );
        })()}

        {/* ==================== TAB 3: STOCKFISH 19 ANALYSIS LAB ==================== */}
        {activeTab === 'analysis' && (
          <div className="eq-stack-lg">
            <div className="eq-grid-12">
              <div className="eq-col-7">
                <div style={{ maxWidth: 560, margin: '0 auto' }} className="eq-stack-sm">
                  {detectedLabOpening && (
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--forest">
                        <BookOpen size={13} aria-hidden="true" />
                        <span>
                          {t(user.locale, 'arenaReviewOpeningLabel')}:{' '}
                          <strong className="eq-mono">{detectedLabOpening.eco}</strong>{' '}
                          {user.locale === 'es'
                            ? detectedLabOpening.nameEs
                            : detectedLabOpening.name}
                        </span>
                      </span>
                    </div>
                  )}

                  {user.blindfoldMode && (
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--gold">
                        <EyeOff size={13} aria-hidden="true" />
                        {t(user.locale, 'blindfoldBoardActive')}
                      </span>
                      <button
                        type="button"
                        className="eq-btn eq-btn--ghost eq-btn--sm"
                        onClick={() => setBlindfoldMode(false)}
                      >
                        <Eye size={13} aria-hidden="true" />
                        {t(user.locale, 'blindfoldToggleOff')}
                      </button>
                    </div>
                  )}

                  <div className="eq-board-stage-eval-mobile">
                    <EvalBar
                      score={labLines[0]?.score ?? { type: 'cp', value: 0 }}
                      orientation={labOrientation}
                      variant="horizontal"
                    />
                  </div>
                  <div className="eq-board-stage">
                    <div className="eq-board-stage-eval-desktop">
                      <EvalBar
                        score={labLines[0]?.score ?? { type: 'cp', value: 0 }}
                        orientation={labOrientation}
                        variant="vertical"
                      />
                    </div>
                    <div
                      className={user.blindfoldMode ? 'eq-board--blindfold' : undefined}
                      style={{ flex: 1, minWidth: 0 }}
                    >
                      <ChessBoard
                        fen={labFen}
                        orientation={labOrientation}
                        allowedColor="both"
                        interactive
                        boardTheme={user.boardTheme}
                        showCoordinates={user.showCoordinates}
                        lastMove={labSelectedLastMove}
                        arrows={labBestArrow}
                        badge={labSelectedBadge}
                        locale={user.locale}
                        onMove={handleLabMove}
                      />
                    </div>
                  </div>

                  {labEvalGraphPoints.length > 0 && (
                    <EvalGraph
                      points={labEvalGraphPoints}
                      activePly={labPly}
                      locale={user.locale}
                      onSelectPly={selectLabPly}
                    />
                  )}
                </div>
              </div>

              <div className="eq-col-5 eq-stack">
                {/* Syzygy 7-Piece Tablebase Card (auto-hidden when > 7 pieces) */}
                <SyzygyTablebaseCard
                  fen={labFen}
                  locale={user.locale}
                  isOnline={pwa.isOnline}
                  onPlayMove={handleLabUciMove}
                />

                {/* Hybrid 2-Layer Opening Explorer (Offline Master Book + Lichess PKCE) */}
                <OpeningExplorerPanel
                  fen={labFen}
                  locale={user.locale}
                  isOnline={pwa.isOnline}
                  onPlayMove={handleLabUciMove}
                />

                {/* Full-Game CAPS Review Panel */}
              <div className="eq-caps-summary">
                <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                      {t(user.locale, 'arenaReviewTitle')}
                    </span>
                  </div>
                  {labReviewRunning ? (
                    <button
                      type="button"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      onClick={handleCancelFullReview}
                    >
                      <X size={14} aria-hidden="true" />
                      {t(user.locale, 'arenaReviewCancel')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      id="arena-run-review-btn"
                      className="eq-btn eq-btn--primary eq-btn--sm"
                      disabled={labMoves.length === 0}
                      onClick={() => void handleRunFullReview()}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      {t(user.locale, 'arenaAnalysisRunReview')}
                    </button>
                  )}
                </div>

                {labReviewRunning && labReviewProgress && (
                  <div className="eq-stack-sm" style={{ gap: 6 }} aria-live="polite">
                    <div className="eq-row-between" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      <span>
                        {tf(
                          user.locale,
                          labReviewProgress.phase === 'pass1'
                            ? 'arenaReviewProgressPass1'
                            : 'arenaReviewProgressPass2',
                          {
                            done: labReviewProgress.done,
                            total: Math.max(1, labReviewProgress.total),
                          },
                        )}
                      </span>
                      <span className="eq-mono" style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {labReviewProgress.percent}%
                      </span>
                    </div>
                    <div className="eq-progress-track">
                      <div
                        className="eq-progress-fill"
                        style={{ width: `${labReviewProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {labReviewError && (
                  <div
                    role="alert"
                    className="eq-card eq-card--subtle"
                    style={{
                      padding: 10,
                      fontSize: '0.82rem',
                      background: 'var(--bg-danger-subtle)',
                      color: 'var(--text-danger)',
                    }}
                  >
                    {labReviewError}
                  </div>
                )}

                {labReview ? (
                  <div className="eq-stack-sm" style={{ gap: 10 }}>
                    <div className="eq-caps-sides">
                      <div className="eq-caps-side-card">
                        <span className="eq-display-kicker">
                          {t(user.locale, 'arenaReviewWhiteAccuracy')}
                        </span>
                        <span className="eq-caps-side-score">
                          {labReview.caps.whiteAccuracy}%
                        </span>
                      </div>
                      <div className="eq-caps-side-card">
                        <span className="eq-display-kicker">
                          {t(user.locale, 'arenaReviewBlackAccuracy')}
                        </span>
                        <span className="eq-caps-side-score">
                          {labReview.caps.blackAccuracy}%
                        </span>
                      </div>
                    </div>

                    <div className="eq-caps-quality-pills">
                      {CAPS_QUALITY_ORDER.filter(
                        (item) => labReview.caps.counts[item.quality] > 0,
                      ).map((item) => (
                        <span
                          key={item.quality}
                          className="eq-caps-quality-pill"
                          style={{ background: item.bg, color: item.color }}
                        >
                          <span>{t(user.locale, item.labelKey)}</span>
                          <span className="eq-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {labReview.caps.counts[item.quality]}
                          </span>
                        </span>
                      ))}
                    </div>

                    {labReview.turningPoints.length > 0 ? (
                      <div className="eq-stack-sm" style={{ gap: 6 }}>
                        <span className="eq-display-kicker">
                          {t(user.locale, 'arenaReviewTurningPoints')}
                        </span>
                        <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          {labReview.turningPoints.slice(0, 6).map((tp) => {
                            const tpPly = labReview.plies[tp - 1];
                            if (!tpPly) return null;
                            const moveNum = Math.ceil(tp / 2);
                            const sep = tp % 2 === 1 ? '.' : '…';
                            return (
                              <button
                                key={`tp-${tp}`}
                                type="button"
                                className="eq-caps-tp-btn"
                                onClick={() => selectLabPly(tp)}
                              >
                                {moveNum}
                                {sep}
                                {tpPly.san}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {t(user.locale, 'arenaReviewNoTurningPoints')}
                      </span>
                    )}

                    {/* Selected ply Tier 0 Coach Nova prose */}
                    {selectedReviewedPly && (
                      <div
                        className="eq-card eq-card--subtle"
                        style={{ padding: 12, fontSize: '0.84rem', lineHeight: 1.5 }}
                        aria-live="polite"
                      >
                        <div className="eq-row-between" style={{ marginBottom: 4, gap: 6, flexWrap: 'wrap' }}>
                          <span className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                            {tf(user.locale, 'arenaReviewPlyCoach', {
                              ply: selectedReviewedPly.ply,
                            })}
                          </span>
                          <span className="eq-mono" style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                            {selectedReviewedPly.san} · {selectedReviewedPly.scoreDisplay}
                          </span>
                        </div>
                        <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                          {user.locale === 'es'
                            ? selectedReviewedPly.explanationEs
                            : selectedReviewedPly.explanationEn}
                        </p>
                      </div>
                    )}

                    {/* Overall Game Summary */}
                    <div
                      className="eq-card eq-card--subtle"
                      style={{ padding: 12, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}
                    >
                      <div className="eq-display-kicker" style={{ marginBottom: 4 }}>
                        {t(user.locale, 'arenaReviewSummaryTitle')}
                      </div>
                      {user.locale === 'es' ? labReview.summaryEs : labReview.summaryEn}
                    </div>

                    {/* Opt-In Tier 3 Workers AI Post-Game Summary (Strictly User-Initiated) */}
                    {cloudUser && user.workersAiSummaryEnabled && (
                      <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 12, gap: 8 }}>
                        <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <span className="eq-display-kicker" style={{ color: 'var(--text-gold)' }}>
                            {t(user.locale, 'modelsEdgeResultTitle')}
                          </span>
                          <span className="eq-badge eq-badge--gold eq-mono">
                            {tf(user.locale, 'modelsEdgeSummaryRemaining', {
                              count:
                                edgeSummaryResult?.remainingToday ??
                                workersAiCoachProvider.getQuotaState().remainingToday ??
                                DEFAULT_MAX_EDGE_SUMMARIES_PER_DAY,
                            })}
                          </span>
                        </div>

                        <button
                          type="button"
                          className="eq-btn eq-btn--outline eq-btn--sm"
                          disabled={edgeSummaryLoading || !pwa.isOnline}
                          onClick={() => void handleRequestEdgeSummary()}
                        >
                          <Sparkles size={14} aria-hidden="true" />
                          {edgeSummaryLoading
                            ? t(user.locale, 'modelsEdgeGenerating')
                            : t(user.locale, 'modelsEdgeGenerateBtn')}
                        </button>

                        {edgeSummaryResult && (
                          edgeSummaryResult.available && edgeSummaryResult.summary ? (
                            <p
                              role="status"
                              aria-live="polite"
                              style={{
                                margin: 0,
                                fontSize: '0.84rem',
                                lineHeight: 1.5,
                                color: 'var(--text-primary)',
                              }}
                            >
                              {edgeSummaryResult.summary}
                            </p>
                          ) : (
                            <p
                              role="status"
                              aria-live="polite"
                              style={{
                                margin: 0,
                                fontSize: '0.8rem',
                                color: 'var(--text-warning)',
                              }}
                            >
                              {edgeSummaryResult.reason === 'quota_exceeded'
                                ? t(user.locale, 'modelsEdgeQuotaExceeded')
                                : edgeSummaryResult.reason === 'unauthenticated'
                                  ? t(user.locale, 'modelsEdgeUnauthenticated')
                                  : t(user.locale, 'modelsEdgeUnavailableNote')}
                            </p>
                          )
                        )}
                      </div>
                    )}
                  </div>
                ) : !labReviewRunning ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {t(user.locale, 'arenaReviewNoReviewYet')}.
                    </strong>{' '}
                    {t(user.locale, 'arenaReviewNoReviewHint')}
                  </div>
                ) : null}
              </div>

              <div className="eq-card eq-stack">
                <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                      Stockfish 19 MultiPV
                    </span>
                    <h2 style={{ fontSize: '1.1rem', marginTop: 2 }}>
                      {es ? 'Top 3 líneas del motor' : 'Top 3 engine lines'}
                    </h2>
                  </div>
                  <span className="eq-badge eq-badge--forest eq-mono">
                    {labBusy
                      ? `${t(user.locale, 'arenaDepthLabel')} ${labDepth}…`
                      : `${t(user.locale, 'arenaDepthLabel')} ${labDepth}`}
                  </span>
                </div>

                <div className="eq-stack-sm" style={{ gap: 8 }} aria-live="polite">
                  {labBusy && labLines.length === 0 ? (
                    <div
                      className="eq-card eq-card--subtle"
                      style={{ padding: 12, fontSize: '0.84rem', color: 'var(--text-secondary)' }}
                    >
                      {es
                        ? 'Analizando posición con Stockfish 19…'
                        : 'Analyzing position with Stockfish 19…'}
                    </div>
                  ) : labPositionStatus.over ? (
                    <div
                      className="eq-card eq-card--subtle"
                      style={{ padding: 12, fontSize: '0.84rem', color: 'var(--text-secondary)' }}
                    >
                      {labPositionStatus.type === 'checkmate'
                        ? es
                          ? 'Jaque mate en el tablero. No hay jugadas legales para analizar.'
                          : 'Checkmate on the board. There are no legal moves to analyze.'
                        : es
                          ? 'Posición finalizada en tablas. No hay jugadas legales para analizar.'
                          : 'Game ended in a draw. There are no legal moves to analyze.'}
                    </div>
                  ) : labError || (!labBusy && labLines.length === 0) ? (
                    <div
                      className="eq-card eq-stack-sm"
                      role="alert"
                      style={{
                        padding: 14,
                        background: 'var(--bg-danger-subtle)',
                        borderColor: 'var(--text-danger)',
                      }}
                    >
                      <div className="eq-row" style={{ gap: 8 }}>
                        <AlertTriangle size={16} color="var(--text-danger)" aria-hidden="true" />
                        <strong style={{ fontSize: '0.86rem', color: 'var(--text-danger)' }}>
                          {t(user.locale, 'arenaEngineErrorTitle')}
                        </strong>
                      </div>
                      <p style={{ fontSize: '0.82rem', color: 'var(--text-primary)', margin: 0 }}>
                        {t(user.locale, 'arenaEngineErrorBody')}
                      </p>
                      <button
                        type="button"
                        className="eq-btn eq-btn--outline eq-btn--sm"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => void runLabAnalysis(labFen)}
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        {t(user.locale, 'engineRetry')}
                      </button>
                    </div>
                  ) : (
                    labLines.map((line) => {
                      const sanMoves = new ChessRules(labFen).uciLineToSan(line.pv, 6);
                      return (
                        <div
                          key={line.multipv}
                          className="eq-card eq-card--subtle eq-row"
                          style={{ padding: '10px 12px', gap: 10, alignItems: 'flex-start' }}
                        >
                          <span
                            className="eq-mono"
                            style={{
                              padding: '3px 7px',
                              borderRadius: 7,
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              background: 'var(--accent-primary)',
                              color: 'var(--text-on-hero)',
                              minWidth: 50,
                              textAlign: 'center',
                            }}
                          >
                            {formatEngineScore(line.score)}
                          </span>
                          <span className="eq-mono" style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
                            {sanMoves.join(' ')}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => setLabOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                  >
                    <RefreshCw size={14} aria-hidden="true" /> {t(user.locale, 'flipBoard')}
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => setLabImportOpen(true)}
                  >
                    <Upload size={14} aria-hidden="true" /> FEN / PGN
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--coral eq-btn--sm"
                    onClick={() => handleBranchFromLab(labPly)}
                  >
                    <Swords size={14} aria-hidden="true" />{' '}
                    {t(user.locale, 'branchPracticeFromHere')}
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm"
                    onClick={() => {
                      resetLabReviewState();
                      labRulesRef.current = new ChessRules();
                      setLabStartFen(STARTING_FEN);
                      setLabMoves([]);
                      setLabPly(0);
                      setLabFen(STARTING_FEN);
                      void runLabAnalysis(STARTING_FEN);
                    }}
                  >
                    <RotateCcw size={14} aria-hidden="true" /> {es ? 'Inicio' : 'Reset'}
                  </button>
                </div>

                {/* Voice & Blindfold Toggles for Analysis Lab (Progressive Disclosure) */}
                <details className="eq-disclosure">
                  <summary>
                    <span className="eq-disclosure-summary-main">
                      {(user.voiceVerbosity ?? 'off') === 'off' ? (
                        <VolumeX size={14} aria-hidden="true" />
                      ) : (
                        <Volume2 size={14} color="var(--text-accent)" aria-hidden="true" />
                      )}
                      <span>{t(user.locale, 'voiceSectionTitle')}</span>
                    </span>
                    {user.blindfoldMode && (
                      <span className="eq-badge eq-badge--gold">
                        {t(user.locale, 'blindfoldToggleOn')}
                      </span>
                    )}
                  </summary>
                  <div className="eq-disclosure-body">
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className="eq-display-kicker">{t(user.locale, 'voiceVerbosityLabel')}</span>
                      <button
                        type="button"
                        aria-pressed={Boolean(user.blindfoldMode)}
                        className={`eq-pill ${user.blindfoldMode ? 'eq-pill--forest' : ''}`}
                        style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                        onClick={() => setBlindfoldMode(!user.blindfoldMode)}
                      >
                        <EyeOff size={13} aria-hidden="true" />
                        {user.blindfoldMode
                          ? t(user.locale, 'blindfoldToggleOn')
                          : t(user.locale, 'blindfoldToggleOff')}
                      </button>
                    </div>
                    <div
                      className="eq-row"
                      style={{ gap: 6, flexWrap: 'wrap' }}
                      role="group"
                      aria-label={t(user.locale, 'voiceVerbosityLabel')}
                    >
                      {VOICE_MODES.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={(user.voiceVerbosity ?? 'off') === opt.value}
                          className={`eq-pill ${
                            (user.voiceVerbosity ?? 'off') === opt.value ? 'eq-pill--forest' : ''
                          }`}
                          style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                          onClick={() => setVoiceVerbosity(opt.value)}
                        >
                          {t(user.locale, opt.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>
                </details>
              </div>

              <MoveHistoryPanel
                moves={labMoves}
                activePly={labPly}
                locale={user.locale}
                onSelectPly={selectLabPly}
                onCopyPgn={
                  labMoves.length > 0
                    ? () => copyText(buildPgnFromMoves(labStartFen, labMoves), 'PGN')
                    : undefined
                }
                onCopyFen={() => copyText(labFen, 'FEN')}
                onBranchFromPly={handleBranchFromLab}
              />
              </div>
            </div>

            {/* Collapsible Game & Study Browser (Lichess + Master Classics + .pgn Import) */}
            <div className="eq-card eq-stack">
              <div className="eq-row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="eq-row" style={{ gap: 8 }}>
                    <Globe size={17} color="var(--text-accent)" aria-hidden="true" />
                    <h2 style={{ fontSize: '1.1rem', margin: 0 }}>{t(user.locale, 'browserTitle')}</h2>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {t(user.locale, 'browserSubtitle')}
                  </p>
                </div>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  aria-expanded={labBrowserOpen}
                  onClick={() => setLabBrowserOpen((open) => !open)}
                >
                  {labBrowserOpen ? (
                    <>
                      <ChevronUp size={15} aria-hidden="true" />
                      {t(user.locale, 'browserToggleHide')}
                    </>
                  ) : (
                    <>
                      <ChevronDown size={15} aria-hidden="true" />
                      {t(user.locale, 'browserToggleShow')}
                    </>
                  )}
                </button>
              </div>

              {labBrowserOpen && (
                <LichessGameBrowser
                  locale={user.locale}
                  isOnline={pwa.isOnline}
                  onLoadGame={handleLoadStudyGame}
                  onBranchGame={handleBranchStudyGame}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* ==================== MODALS ==================== */}
      {/* Confirmation Guard Modal (Resign / Discard Active Match) */}
      <Modal
        open={Boolean(confirmMatchAction)}
        onClose={() => setConfirmMatchAction(null)}
        closeLabel={t(user.locale, 'modalClose')}
        title={
          confirmMatchAction === 'resign'
            ? t(user.locale, 'confirmResignTitle')
            : es
              ? '¿Descartar partida en curso?'
              : 'Discard active match?'
        }
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', margin: 0 }}>
            {confirmMatchAction === 'resign'
              ? t(user.locale, 'confirmResignBody')
              : es
                ? 'Volver a los ajustes terminará la partida actual en progreso sin guardar el resultado.'
                : 'Returning to match setup will end your active game in progress without saving the result.'}
          </p>
          <div className="eq-row" style={{ gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              onClick={() => setConfirmMatchAction(null)}
            >
              {t(user.locale, 'cancel')}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--danger"
              onClick={() => {
                const action = confirmMatchAction;
                setConfirmMatchAction(null);
                if (action === 'resign') {
                  const resigningColor: PieceColor =
                    playMode === 'ai' ? playerColor : rulesRef.current.turn();
                  finalizeGame(
                    {
                      over: true,
                      type: 'checkmate',
                      winner: resigningColor === 'w' ? 'b' : 'w',
                    },
                    moves,
                    es ? 'Abandono' : 'Resignation',
                  );
                } else if (action === 'new_game') {
                  exitToMatchSetup();
                }
              }}
            >
              {confirmMatchAction === 'resign'
                ? es
                  ? 'Rendirse en la partida'
                  : 'Resign match'
                : es
                  ? 'Iniciar nueva partida'
                  : 'Start new game'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Game Over Modal */}
      <Modal
        open={gameOverModalOpen && Boolean(finishedMatch)}
        onClose={() => setGameOverModalOpen(false)}
        closeLabel={t(user.locale, 'modalClose')}
        title={
          finishedMatch?.result === 'win'
            ? t(user.locale, 'matchResultVictory')
            : finishedMatch?.result === 'draw'
              ? t(user.locale, 'matchResultDraw')
              : t(user.locale, 'matchResultDefeat')
        }
      >
        {finishedMatch && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            <div className="eq-row" style={{ justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="eq-badge eq-badge--forest">
                {finishedMatch.termination}
              </span>
              {finishedMatch.unrated && (
                <span className="eq-badge eq-badge--coral">
                  {t(user.locale, 'branchBannerTitle')}
                </span>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">{t(user.locale, 'accuracy')}</div>
                <div className="eq-mono" style={{ fontSize: '1.35rem', fontWeight: 700 }}>
                  {finishedMatch.accuracy}%
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">Elo</div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 700,
                    color: finishedMatch.unrated
                      ? 'var(--text-muted)'
                      : finishedMatch.eloDelta >= 0
                        ? 'var(--text-accent)'
                        : 'var(--text-danger)',
                  }}
                >
                  {finishedMatch.unrated
                    ? '0'
                    : finishedMatch.eloDelta >= 0
                      ? `+${finishedMatch.eloDelta}`
                      : finishedMatch.eloDelta}
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">XP</div>
                <div
                  className="eq-mono"
                  style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-gold)' }}
                >
                  +{finishedMatch.xpEarned}
                </div>
              </div>
            </div>

            <div className="eq-stack-sm">
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--full"
                onClick={() => {
                  const pgn = finishedMatch.pgn;
                  const savedMoves = moves;
                  setGameOverModalOpen(false);
                  loadPgnIntoLab(pgn, savedMoves);
                }}
              >
                <Microscope size={16} aria-hidden="true" />
                {t(user.locale, 'reviewGame')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--full"
                onClick={handleRematch}
              >
                <RotateCcw size={15} aria-hidden="true" />
                {branchContext
                  ? t(user.locale, 'branchRetryFromPoint')
                  : t(user.locale, 'rematchLabel')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--ghost eq-btn--sm eq-btn--full"
                onClick={exitToMatchSetup}
              >
                <Sliders size={14} aria-hidden="true" />
                {t(user.locale, 'newMatchSetup')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Puzzle Rush Summary Modal */}
      <Modal
        open={Boolean(rushSummary)}
        onClose={() => setRushSummary(null)}
        closeLabel={t(user.locale, 'modalClose')}
        title={rushSummary?.reason || t(user.locale, 'puzzleRush')}
      >
        {rushSummary && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            {rushSummary.isRecord && (
              <span className="eq-badge eq-badge--gold" style={{ alignSelf: 'center' }}>
                {es ? 'Nuevo récord personal' : 'New personal record'}
              </span>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">{es ? 'Resueltos' : 'Solved'}</div>
                <div className="eq-mono" style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                  {rushSummary.score}
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">{t(user.locale, 'puzzleRatingLabel')}</div>
                <div
                  className="eq-mono"
                  style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-accent)' }}
                >
                  {rushSummary.puzzleRating}
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">XP</div>
                <div
                  className="eq-mono"
                  style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-gold)' }}
                >
                  +{rushSummary.xp}
                </div>
              </div>
            </div>
            <div className="eq-row" style={{ gap: 10 }}>
              <button
                type="button"
                className="eq-btn eq-btn--coral"
                style={{ flex: 1 }}
                onClick={() => {
                  setRushSummary(null);
                  startRush();
                }}
              >
                {es ? 'Jugar de nuevo' : 'Play again'}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline"
                onClick={() => setRushSummary(null)}
              >
                {t(user.locale, 'dismiss')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* FEN / PGN Import Modal for Stockfish Lab */}
      <Modal
        open={labImportOpen}
        onClose={() => setLabImportOpen(false)}
        closeLabel={t(user.locale, 'modalClose')}
        title={es ? 'Importar FEN o PGN' : 'Import FEN or PGN'}
      >
        <div className="eq-stack">
          <div className="eq-stack-sm" style={{ gap: 6 }}>
            <label
              htmlFor={labImportId}
              style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)' }}
            >
              {t(user.locale, 'arenaAnalysisPastePgn')}
            </label>
            <textarea
              id={labImportId}
              className="eq-input eq-mono"
              rows={5}
              value={labImportText}
              onChange={(e) => setLabImportText(e.target.value)}
              placeholder={
                es
                  ? 'Pega aquí una posición FEN o partida PGN…'
                  : 'Paste any FEN string or full PGN notation here…'
              }
            />
          </div>
          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--full"
            onClick={handleLabImport}
          >
            {t(user.locale, 'arenaAnalysisLoadFen')}
          </button>
        </div>
      </Modal>
    </div>
  );
};

