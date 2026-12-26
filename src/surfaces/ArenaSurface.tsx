import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Clock,
  Cpu,
  Flag,
  Flame,
  GitBranch,
  Globe,
  Heart,
  Lightbulb,
  Microscope,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Swords,
  Undo2,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { EvalBar } from '../components/EvalBar';
import { EvalGraph, type EvalGraphPoint } from '../components/EvalGraph';
import { MoveHistoryPanel } from '../components/MoveHistoryPanel';
import { OnlineArenaPanel } from '../components/OnlineArenaPanel';
import { PlayerStrip } from '../components/PlayerStrip';
import { soundEngine } from '../core/audio/SoundEngine';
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
import { stockfishService } from '../core/engine/StockfishService';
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
  Puzzle,
  SquareBadge,
} from '../core/storage/types';
import {
  detectSacrificeMove,
  extractMoveFacts,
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
import aiMatchImg from '../assets/ai-match.webp';
import { Modal } from '../design-system/components/Modal';
import { PUZZLE_BANK } from '../data/puzzles';
import { useApp } from '../state/AppContext';

type ArenaTab = 'play' | 'online' | 'rush' | 'analysis';
type PlaySubMode = 'ai' | 'friend';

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

interface BotPreset {
  id: string;
  labelEn: string;
  labelEs: string;
  elo: number;
}

const BOT_PRESETS: BotPreset[] = [
  { id: 'beginner', labelEn: 'Beginner', labelEs: 'Principiante', elo: 700 },
  { id: 'intermediate', labelEn: 'Intermediate', labelEs: 'Intermedio', elo: 1150 },
  { id: 'club', labelEn: 'Club Pro', labelEs: 'Club Pro', elo: 1550 },
  { id: 'master', labelEn: 'Master', labelEs: 'Maestro', elo: 2000 },
  { id: 'gm', labelEn: 'Grandmaster', labelEs: 'Gran Maestro', elo: 2400 },
];

interface BranchPracticeContext {
  startFen: string;
  sourceLabel: string;
  unratedPractice: boolean;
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
    engineStatus,
    ensureEngineReady,
    arenaIntent,
    clearArenaIntent,
    pushToast,
    addXp,
    updatePuzzleRating,
    setPremoveEnabled,
    recordGameResult,
    recordPuzzleResult,
    updateUser,
  } = useApp();

  const es = user.locale === 'es';
  const labImportId = useId();

  // Top-level Arena mode
  const [activeTab, setActiveTab] = useState<ArenaTab>('play');
  const [pendingOnlineRoom, setPendingOnlineRoom] = useState<string | null>(null);

  // ==================== PLAY (AI & FRIEND) STATE ====================
  const [inMatch, setInMatch] = useState<boolean>(false);
  const [playMode, setPlayMode] = useState<PlaySubMode>('ai');
  const [botPreset, setBotPreset] = useState<BotPreset>(BOT_PRESETS[1]);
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
  const [coachMsg, setCoachMsg] = useState<{ title: string; body: string; color?: string }>({
    title: 'Coach Nova',
    body: es
      ? 'Stockfish 19 evaluará tus jugadas en tiempo real.'
      : 'Stockfish 19 will evaluate your moves in real time.',
  });
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [aiThinking, setAiThinking] = useState<boolean>(false);
  const [gameOverModal, setGameOverModal] = useState<{
    result: 'win' | 'loss' | 'draw';
    termination: string;
    accuracy: number;
    eloDelta: number;
    xpEarned: number;
    pgn: string;
    unrated?: boolean;
  } | null>(null);

  // Clocks & synchronized refs (prevents stale closures across async engine replies)
  const [whiteSec, setWhiteSec] = useState<number>(600);
  const [blackSec, setBlackSec] = useState<number>(600);
  const matchActiveRef = useRef<boolean>(false);
  const matchEvalTokenRef = useRef<number>(0);
  const playerColorRef = useRef<PieceColor>('w');
  const botPresetRef = useRef<BotPreset>(BOT_PRESETS[1]);
  const playModeRef = useRef<PlaySubMode>('ai');
  const branchContextRef = useRef<BranchPracticeContext | null>(null);
  const premoveRef = useRef<PremoveSpec | null>(null);
  const prevEvalRef = useRef<{ score: EngineScore; bestMove: string | null; pv: string[] }>({
    score: { type: 'cp', value: 15 },
    bestMove: 'e2e4',
    pv: ['e2e4'],
  });
  const gameSavedRef = useRef<boolean>(false);

  useEffect(() => {
    playerColorRef.current = playerColor;
    botPresetRef.current = botPreset;
    playModeRef.current = playMode;
    branchContextRef.current = branchContext;
  }, [playerColor, botPreset, playMode, branchContext]);

  const updatePremove = useCallback((next: PremoveSpec | null) => {
    premoveRef.current = next;
    setPremove(next);
  }, []);

  // ==================== PUZZLE RUSH STATE ====================
  const [rushRunning, setRushRunning] = useState<boolean>(false);
  const [rushScore, setRushScore] = useState<number>(0);
  const [rushLives, setRushLives] = useState<number>(3);
  const [rushTime, setRushTime] = useState<number>(180);
  const [rushQueue, setRushQueue] = useState<Puzzle[]>([]);
  const [rushStep, setRushStep] = useState<number>(0);
  const [rushFen, setRushFen] = useState<string>(STARTING_FEN);
  const [rushLastMove, setRushLastMove] = useState<{ from: string; to: string } | null>(null);
  const [rushBadge, setRushBadge] = useState<SquareBadge | null>(null);
  const [rushLocked, setRushLocked] = useState<boolean>(false);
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
  const [labReview, setLabReview] = useState<GameReviewResult | null>(null);
  const [labReviewRunning, setLabReviewRunning] = useState<boolean>(false);
  const [labReviewProgress, setLabReviewProgress] = useState<ReviewProgress | null>(null);
  const [labReviewError, setLabReviewError] = useState<string | null>(null);

  // Clean up any in-flight CAPS review on unmount
  useEffect(() => {
    return () => {
      labReviewAbortRef.current?.abort();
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
    setLabReview(null);
    setLabReviewRunning(false);
    setLabReviewProgress(null);
    setLabReviewError(null);
  }, []);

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
      setInMatch(false);
      setActiveTab('online');
      if (arenaIntent.roomCode) {
        setPendingOnlineRoom(arenaIntent.roomCode);
      }
    } else if (arenaIntent.tab === 'friend') {
      setPlayMode('friend');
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
    if (!inMatch || timeControl.baseSeconds === 0 || gameOverModal) return;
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
  }, [inMatch, timeControl.baseSeconds, gameOverModal, fen]);

  // ==================== PUZZLE RUSH TIMER ====================
  useEffect(() => {
    if (!rushRunning) return;
    const timer = setInterval(() => {
      setRushTime((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          endRush(es ? '¡Se acabó el tiempo!' : 'Time is up!', rushScore);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rushRunning, rushScore]);

  // Keyboard navigation for move history (ArrowLeft / ArrowRight)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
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
    const activeBot = botPresetRef.current;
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
            activeBot.elo,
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
            ? `Stockfish 19 (${es ? activeBot.labelEs : activeBot.labelEn})`
            : es
              ? 'Amigo (local)'
              : 'Local friend',
        opponentElo: activePlayMode === 'ai' ? activeBot.elo : user.elo,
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
          ? 'Stockfish 19'
          : 'Pass & Play',
    );
    soundEngine.play(result === 'win' ? 'victory' : 'check');

    setGameOverModal({
      result,
      termination,
      accuracy,
      eloDelta,
      xpEarned,
      pgn,
      unrated: isUnrated,
    });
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
    setAiThinking(true);
    try {
      await ensureEngineReady();
      if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;

      const currentFen = rulesRef.current.fen();
      const res = await stockfishService.getBotMove(
        currentFen,
        botPresetRef.current.elo,
      );
      if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;

      let uci = res.bestMove;
      if (!uci) {
        const legal = rulesRef.current.getLegalMoves();
        uci = legal[0]?.uci ?? null;
      }
      if (!uci) return;

      const moved = rulesRef.current.makeUciMove(uci);
      if (!moved) return;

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
      let nextScore: EngineScore = res.lines[0]?.score ?? evalScore;
      let nextBest: string | null = null;
      let nextPv: string[] = [];
      try {
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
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

      soundEngine.play(
        rulesRef.current.inCheck()
          ? 'check'
          : moved.isCastle
            ? 'castle'
            : moved.captured
              ? 'capture'
              : 'move',
      );

      const status = rulesRef.current.getStatus();
      if (status.over) {
        finalizeGame(status, updatedMoves);
      }
    } finally {
      setAiThinking(false);
    }
  };

  const startMatch = (options?: StartMatchOptions) => {
    void ensureEngineReady();
    stockfishService.newGame();
    const token = ++matchEvalTokenRef.current;
    updatePremove(null);

    const resolvedMode: PlaySubMode = options?.playModeOverride ?? playModeRef.current;
    if (resolvedMode !== playModeRef.current) {
      playModeRef.current = resolvedMode;
      setPlayMode(resolvedMode);
    }

    const resolvedBot = options?.botId
      ? BOT_PRESETS.find((b) => b.id === options.botId) ?? botPresetRef.current
      : botPresetRef.current;
    if (resolvedBot.id !== botPresetRef.current.id) {
      botPresetRef.current = resolvedBot;
      setBotPreset(resolvedBot);
    }

    const requestedFen = options?.startFen?.trim();
    const initialRules = requestedFen ? new ChessRules(requestedFen) : new ChessRules();
    const resolvedStartFen = initialRules.fen();

    rulesRef.current = initialRules;
    gameSavedRef.current = false;
    matchActiveRef.current = true;
    setConfirmMatchAction(null);
    setMatchStartFen(resolvedStartFen);

    const isCustomBranch = Boolean(options?.startFen);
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
    setGameOverModal(null);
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
          ? es
            ? `Juegas con ${chosenColor === 'w' ? 'blancas' : 'negras'} contra Stockfish 19 (${resolvedBot.elo} Elo). Controla el centro.`
            : `You play ${chosenColor === 'w' ? 'White' : 'Black'} vs. Stockfish 19 (${resolvedBot.elo} Elo). Control the center.`
          : es
            ? 'Partida local contra un amigo. Mueven las blancas primero.'
            : 'Local pass and play match started. White moves first.',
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
    } else if (isCustomBranch && coachEnabled) {
      // Seed prevEvalRef accurately for custom starting positions
      void (async () => {
        try {
          await ensureEngineReady();
          if (!matchActiveRef.current || matchEvalTokenRef.current !== token) return;
          const res = await stockfishService.analyze({
            fen: resolvedStartFen,
            depth: 9,
            multiPV: 1,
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

  const handleMatchMove = async (
    from: string,
    to: string,
    promotion?: PromotionPiece,
  ) => {
    if (aiThinking || gameOverModal) return;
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

    soundEngine.play(
      rulesRef.current.inCheck()
        ? 'check'
        : moved.isCastle
          ? 'castle'
          : moved.captured
            ? 'capture'
            : 'move',
    );

    const status = rulesRef.current.getStatus();

    // Evaluate with Stockfish 19 for genuine move classification & Tier 0 Coach Nova narration
    let scoreAfter: EngineScore = beforeSnapshot.score;
    let classification = undefined;
    if (coachEnabled && !status.over) {
      try {
        await ensureEngineReady();
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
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

        setCoachMsg({
          title: commentary.title,
          body: groundedBody || commentary.body,
          color: classification.color,
        });
        setBadge({
          square: moved.to,
          symbol: classification.symbol,
          color: classification.color,
        });
        if (classification.quality === 'brilliant') {
          soundEngine.play('brilliant');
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
      Boolean(gameOverModal) ||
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
  }, [aiThinking, inMatch, playMode, gameOverModal, fen, viewPly, moves.length, user.premoveEnabled]);

  const handleCoachHint = async () => {
    if (aiThinking || gameOverModal) return;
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
    if (aiThinking || moves.length === 0 || gameOverModal) return;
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
  const loadRushPuzzle = (queue: Puzzle[], index: number) => {
    const p = queue[index % queue.length];
    setRushStep(0);
    setRushFen(p.fen);
    setRushLastMove(null);
    setRushBadge(null);
    setRushLocked(false);
  };

  const startRush = () => {
    const sorted = [...PUZZLE_BANK].sort((a, b) => a.elo - b.elo);
    setRushQueue(sorted);
    setRushScore(0);
    setRushLives(3);
    setRushTime(180);
    setRushSummary(null);
    setRushRunning(true);
    loadRushPuzzle(sorted, 0);
    soundEngine.play('success');
  };

  const endRush = (reason: string, finalScore: number) => {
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
        setTimeout(() => {
          const rep = p.moves[nextStep];
          r.makeUciMove(rep);
          setRushFen(r.fen());
          setRushLastMove({ from: rep.slice(0, 2), to: rep.slice(2, 4) });
          setRushBadge(null);
          setRushStep(nextStep + 1);
          setRushLocked(false);
        }, 320);
      } else {
        recordPuzzleResult(p.id, 0);
        updatePuzzleRating(p.elo, 120, true);
        const nextScore = rushScore + 1;
        setRushScore(nextScore);
        setRushLocked(true);
        setTimeout(() => loadRushPuzzle(rushQueue, nextScore), 380);
      }
    } else {
      updatePuzzleRating(p.elo, 120, false);
      const nextLives = rushLives - 1;
      setRushLives(nextLives);
      setRushBadge({ square: to, symbol: '✗', color: '#d64545' });
      soundEngine.play('error');
      if (nextLives <= 0) {
        setTimeout(
          () => endRush(es ? '¡Sin vidas restantes!' : 'Out of lives!', rushScore),
          420,
        );
      }
    }
  };

  // ==================== STOCKFISH LAB HANDLERS ====================
  const selectLabPly = (ply: number) => {
    setLabPly(ply);
    const targetFen = ply === 0 ? labStartFen : labMoves[ply - 1].fenAfter;
    setLabFen(targetFen);
    void runLabAnalysis(targetFen);
  };

  const handleLabMove = (from: string, to: string, promo?: PromotionPiece) => {
    const r = new ChessRules(labFen);
    const moved = r.makeMove(from, to, promo);
    if (!moved) return;
    soundEngine.play(moved.captured ? 'capture' : 'move');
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
                  <div>
                    <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                      {t(user.locale, 'arenaDifficultyLabel')}
                    </div>
                    <div className="eq-wrap-pills">
                      {BOT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={botPreset.id === preset.id}
                          className={`eq-pill ${botPreset.id === preset.id ? 'eq-pill--active' : ''}`}
                          onClick={() => {
                            setBotPreset(preset);
                            soundEngine.play('click');
                          }}
                        >
                          {es ? preset.labelEs : preset.labelEn}
                          <span className="eq-mono" style={{ opacity: 0.85, fontSize: '0.75rem' }}>
                            {preset.elo}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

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
                    <span>{t(user.locale, 'playTheGame')}</span>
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
                    onClick={() => {
                      matchActiveRef.current = false;
                      updatePremove(null);
                      setBranchContext(null);
                      setInMatch(false);
                    }}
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
                          playerColor: side,
                          playModeOverride: 'ai',
                        })
                      }
                    >
                      {side === 'w' ? t(user.locale, 'white') : t(user.locale, 'black')}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="eq-btn eq-btn--coral eq-btn--sm"
                    onClick={() =>
                      startMatch({
                        startFen: branchContext.startFen,
                        sourceLabel: branchContext.sourceLabel,
                        unratedPractice: branchContext.unratedPractice,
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
                          ? 'Stockfish 19'
                          : topColor === 'w'
                            ? t(user.locale, 'white')
                            : t(user.locale, 'black')
                    }
                    avatarText={topColor !== playerColor && playMode === 'ai' ? 'SF' : undefined}
                    avatarColor={topColor}
                    rating={
                      topColor === playerColor
                        ? `Elo ${user.elo}`
                        : playMode === 'ai'
                          ? botPreset.elo
                          : null
                    }
                    subtitle={
                      aiThinking && liveTurn === topColor
                        ? es
                          ? 'Pensando…'
                          : 'Thinking…'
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
                    isTurn={liveTurn === topColor && !gameOverModal}
                  />

                  {/* Eval + Board Row */}
                  <div className="eq-board-stage">
                    {coachEnabled && (
                      <div className="eq-board-stage-eval-desktop">
                        <EvalBar score={evalScore} orientation={orientation} variant="vertical" />
                      </div>
                    )}
                    <div style={{ flex: 1 }}>
                      <ChessBoard
                        fen={displayedFen}
                        orientation={orientation}
                        allowedColor={playMode === 'ai' ? playerColor : 'both'}
                        interactive={!aiThinking && !gameOverModal && viewPly === moves.length}
                        premoveEnabled={
                          playMode === 'ai' &&
                          user.premoveEnabled !== false &&
                          !gameOverModal &&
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
                          ? 'Stockfish 19'
                          : bottomColor === 'w'
                            ? t(user.locale, 'white')
                            : t(user.locale, 'black')
                    }
                    avatarText={bottomColor !== playerColor && playMode === 'ai' ? 'SF' : undefined}
                    avatarColor={bottomColor}
                    rating={
                      bottomColor === playerColor
                        ? `Elo ${user.elo}`
                        : playMode === 'ai'
                          ? botPreset.elo
                          : null
                    }
                    subtitle={
                      aiThinking && liveTurn === bottomColor
                        ? es
                          ? 'Pensando…'
                          : 'Thinking…'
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
                    isTurn={liveTurn === bottomColor && !gameOverModal}
                  />
                </div>
              </div>

              {/* Right Sidebar: Coach Nova + Action Controls + SAN History */}
              <div className="eq-col-5 eq-stack">
                <div className="eq-card eq-stack">
                  <div className="eq-row-between">
                    <div>
                      <div className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
                        Coach Nova · Stockfish 19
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

                  {playMode === 'ai' && (
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        aria-pressed={user.premoveEnabled !== false}
                        title={t(user.locale, 'premoveTooltip')}
                        className={`eq-pill ${user.premoveEnabled !== false ? 'eq-pill--active' : ''}`}
                        onClick={() => setPremoveEnabled(!(user.premoveEnabled !== false))}
                      >
                        <Zap size={13} aria-hidden="true" />
                        {user.premoveEnabled !== false
                          ? t(user.locale, 'premoveEnabled')
                          : t(user.locale, 'premoveDisabled')}
                      </button>

                      {premove && (
                        <button
                          type="button"
                          className="eq-badge eq-badge--coral"
                          style={{ cursor: 'pointer', border: 0 }}
                          onClick={() => updatePremove(null)}
                        >
                          {t(user.locale, 'premoveQueuedStatus')}
                        </button>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                    <button
                      type="button"
                      id="arena-hint-btn"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      disabled={aiThinking || Boolean(gameOverModal)}
                      onClick={() => void handleCoachHint()}
                    >
                      <Lightbulb size={15} aria-hidden="true" /> {t(user.locale, 'bestMove')}
                    </button>
                    <button
                      type="button"
                      id="arena-undo-btn"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      disabled={aiThinking || moves.length === 0 || Boolean(gameOverModal)}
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
                      disabled={Boolean(gameOverModal)}
                      onClick={() => setConfirmMatchAction('resign')}
                    >
                      <Flag size={15} aria-hidden="true" /> {t(user.locale, 'resign')}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm eq-btn--full"
                    onClick={() => {
                      if (!gameOverModal && moves.length > 0) {
                        setConfirmMatchAction('new_game');
                      } else {
                        matchActiveRef.current = false;
                        updatePremove(null);
                        setBranchContext(null);
                        setInMatch(false);
                      }
                    }}
                  >
                    <Sliders size={14} aria-hidden="true" />{' '}
                    {es ? 'Ajustes de partida / Nueva partida' : 'Match setup / New game'}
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
        {activeTab === 'rush' && !rushRunning && (
          <div
            className="eq-card eq-card--forest"
            style={{ maxWidth: 620, margin: '0 auto', padding: 32, textAlign: 'center' }}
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
              <p style={{ fontSize: '0.92rem', color: 'var(--text-on-hero-muted)', maxWidth: 420 }}>
                {es
                  ? 'Resuelve el máximo número de tácticas en 3 minutos con 3 vidas. La dificultad sube con cada acierto.'
                  : 'Solve as many escalating tactical puzzles as you can in 3 minutes with 3 lives.'}
              </p>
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
                    Bonus
                  </div>
                  <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 700 }}>
                    +20 XP
                  </div>
                </div>
              </div>
              <button
                id="start-puzzle-rush-btn"
                type="button"
                className="eq-btn eq-btn--coral eq-btn--lg"
                style={{ width: '100%', maxWidth: 280, marginTop: 6 }}
                onClick={startRush}
              >
                {t(user.locale, 'arenaRushStart')} <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'rush' && rushRunning && rushQueue.length > 0 && (() => {
          const curP = rushQueue[rushScore % rushQueue.length];
          const sideToMove = new ChessRules(curP.fen).turn();
          return (
            <div className="eq-grid-12">
              <div className="eq-col-7">
                <div className="eq-board-stage">
                  <div style={{ flex: 1 }}>
                    <ChessBoard
                      fen={rushFen}
                      orientation={sideToMove}
                      allowedColor={sideToMove}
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
                        color: rushTime <= 20 ? 'var(--text-danger)' : 'var(--text-gold)',
                      }}
                    >
                      {formatClock(rushTime)}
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
                    <div className="eq-display-kicker">{es ? 'Vidas' : 'Lives'}</div>
                    <div
                      className="eq-row"
                      style={{ justifyContent: 'center', gap: 3, marginTop: 4 }}
                      aria-label={es ? `${rushLives} de 3 vidas` : `${rushLives} of 3 lives`}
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
                      {sideToMove === 'w'
                        ? es
                          ? 'Juegan blancas'
                          : 'White to move'
                        : es
                          ? 'Juegan negras'
                          : 'Black to move'}
                    </span>
                    <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <span className="eq-badge eq-badge--forest eq-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {t(user.locale, 'puzzleRatingLabel')}: {user.puzzleRating ?? user.elo}
                      </span>
                      <span className="eq-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Elo {curP.elo}
                      </span>
                    </div>
                  </div>
                  <h2 style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                    {es ? 'Encuentra la combinación ganadora' : 'Spot the winning tactic'}
                  </h2>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--full"
                  onClick={() => endRush(es ? 'Sesión finalizada' : 'Session ended', rushScore)}
                >
                  {es ? 'Terminar sprint' : 'Finish sprint'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* ==================== TAB 3: STOCKFISH 19 ANALYSIS LAB ==================== */}
        {activeTab === 'analysis' && (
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
                  <div style={{ flex: 1 }}>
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
                  finalizeGame(
                    {
                      over: true,
                      type: 'checkmate',
                      winner: rulesRef.current.turn() === 'w' ? 'b' : 'w',
                    },
                    moves,
                    es ? 'Abandono' : 'Resignation',
                  );
                } else if (action === 'new_game') {
                  matchActiveRef.current = false;
                  updatePremove(null);
                  setBranchContext(null);
                  setInMatch(false);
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
        open={Boolean(gameOverModal)}
        onClose={() => setGameOverModal(null)}
        closeLabel={t(user.locale, 'modalClose')}
        title={
          gameOverModal?.result === 'win'
            ? es
              ? 'Victoria'
              : 'Victory'
            : gameOverModal?.result === 'draw'
              ? es
                ? 'Tablas'
                : 'Draw'
              : es
                ? 'Fin de la partida'
                : 'Game over'
        }
      >
        {gameOverModal && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            <div className="eq-row" style={{ justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="eq-badge eq-badge--forest">
                {gameOverModal.termination}
              </span>
              {gameOverModal.unrated && (
                <span className="eq-badge eq-badge--coral">
                  {t(user.locale, 'branchBannerTitle')}
                </span>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">{t(user.locale, 'accuracy')}</div>
                <div className="eq-mono" style={{ fontSize: '1.35rem', fontWeight: 700 }}>
                  {gameOverModal.accuracy}%
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">Elo</div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 700,
                    color: gameOverModal.unrated
                      ? 'var(--text-muted)'
                      : gameOverModal.eloDelta >= 0
                        ? 'var(--text-accent)'
                        : 'var(--text-danger)',
                  }}
                >
                  {gameOverModal.unrated
                    ? '0'
                    : gameOverModal.eloDelta >= 0
                      ? `+${gameOverModal.eloDelta}`
                      : gameOverModal.eloDelta}
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">XP</div>
                <div
                  className="eq-mono"
                  style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-gold)' }}
                >
                  +{gameOverModal.xpEarned}
                </div>
              </div>
            </div>

            <div className="eq-stack-sm">
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--full"
                onClick={() => {
                  const pgn = gameOverModal.pgn;
                  const savedMoves = moves;
                  setGameOverModal(null);
                  loadPgnIntoLab(pgn, savedMoves);
                }}
              >
                <Microscope size={16} aria-hidden="true" />
                {t(user.locale, 'reviewGame')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--full"
                onClick={() => {
                  setGameOverModal(null);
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
                }}
              >
                {branchContext
                  ? t(user.locale, 'branchRetryFromPoint')
                  : es
                    ? 'Jugar revancha'
                    : 'Rematch'}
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

