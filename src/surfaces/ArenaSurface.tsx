import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Cpu,
  Flag,
  Flame,
  Globe,
  Heart,
  Lightbulb,
  Microscope,
  RefreshCw,
  RotateCcw,
  Sliders,
  Swords,
  Undo2,
  Upload,
  Users,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { EvalBar } from '../components/EvalBar';
import { MoveHistoryPanel } from '../components/MoveHistoryPanel';
import { OnlineArenaPanel } from '../components/OnlineArenaPanel';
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
import { PIECE_UNICODE } from '../core/chess/pieces';
import { stockfishService } from '../core/engine/StockfishService';
import { t } from '../core/i18n/translations';
import type {
  AnalyzedMoveRecord,
  BoardArrow,
  EngineLine,
  EngineScore,
  GameRecord,
  PieceColor,
  PromotionPiece,
  Puzzle,
  SquareBadge,
} from '../core/storage/types';
import { buildCoachCommentary } from '../core/training/CoachAdvisor';
import { calculateEloDelta } from '../core/training/RatingEngine';
import aiMatchImg from '../assets/ai-match.jpg';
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
  { id: '3+2', label: '3+2 Blitz', baseSeconds: 180, incrementSeconds: 2 },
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

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ArenaSurface: React.FC = () => {
  const {
    user,
    engineStatus,
    arenaIntent,
    clearArenaIntent,
    pushToast,
    addXp,
    adjustElo,
    recordGameResult,
    recordPuzzleResult,
    updateUser,
  } = useApp();

  const es = user.locale === 'es';

  // Top-level Arena mode
  const [activeTab, setActiveTab] = useState<ArenaTab>('play');
  const [pendingOnlineRoom, setPendingOnlineRoom] = useState<string | null>(null);

  // ==================== PLAY (AI & FRIEND) STATE ====================
  const [inMatch, setInMatch] = useState<boolean>(false);
  const [playMode, setPlayMode] = useState<PlaySubMode>('ai');
  const [botPreset, setBotPreset] = useState<BotPreset>(BOT_PRESETS[1]);
  const [timeControl, setTimeControl] = useState<TimeControlOption>(TIME_CONTROLS[1]);
  const [sidePref, setSidePref] = useState<'w' | 'b' | 'random'>('w');
  const [coachEnabled, setCoachEnabled] = useState<boolean>(true);
  const [autoFlipFriend, setAutoFlipFriend] = useState<boolean>(false);

  // Active game refs/state
  const rulesRef = useRef<ChessRules>(new ChessRules());
  const [fen, setFen] = useState<string>(STARTING_FEN);
  const [playerColor, setPlayerColor] = useState<PieceColor>('w');
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [moves, setMoves] = useState<AnalyzedMoveRecord[]>([]);
  const [viewPly, setViewPly] = useState<number>(0);
  const [evalScore, setEvalScore] = useState<EngineScore>({ type: 'cp', value: 15 });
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
  } | null>(null);

  // Clocks
  const [whiteSec, setWhiteSec] = useState<number>(600);
  const [blackSec, setBlackSec] = useState<number>(600);
  const matchActiveRef = useRef<boolean>(false);
  const prevEvalRef = useRef<{ score: EngineScore; bestMove: string | null }>({
    score: { type: 'cp', value: 15 },
    bestMove: 'e2e4',
  });
  const gameSavedRef = useRef<boolean>(false);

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
  } | null>(null);

  // ==================== STOCKFISH LAB (ANALYSIS) STATE ====================
  const labRulesRef = useRef<ChessRules>(new ChessRules());
  const [labFen, setLabFen] = useState<string>(STARTING_FEN);
  const [labOrientation, setLabOrientation] = useState<PieceColor>('w');
  const [labMoves, setLabMoves] = useState<AnalyzedMoveRecord[]>([]);
  const [labPly, setLabPly] = useState<number>(0);
  const [labLines, setLabLines] = useState<EngineLine[]>([]);
  const [labDepth, setLabDepth] = useState<number>(0);
  const [labBusy, setLabBusy] = useState<boolean>(false);
  const [labImportText, setLabImportText] = useState<string>('');
  const [labImportOpen, setLabImportOpen] = useState<boolean>(false);

  // Helper to copy text cleanly
  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    pushToast(`${label} ${es ? 'copiado' : 'copied'}`, 'info');
  };

  // ==================== STOCKFISH LAB ENGINE RUNNER ====================
  const runLabAnalysis = useCallback(async (targetFen: string) => {
    setLabBusy(true);
    setLabLines([]);
    setLabDepth(0);
    try {
      const res = await stockfishService.analyze({
        fen: targetFen,
        depth: 14,
        multiPV: 3,
        onUpdate: (lines, depth) => {
          setLabLines(lines);
          setLabDepth(depth);
        },
      });
      setLabLines(res.lines);
      setLabDepth(res.depth);
    } catch {
      // ignore cancelled/offline errors
    } finally {
      setLabBusy(false);
    }
  }, []);

  const loadPgnIntoLab = useCallback(
    (pgn: string) => {
      const parser = new ChessRules();
      if (!parser.loadPgn(pgn)) {
        pushToast(es ? 'PGN inválido' : 'Invalid PGN', 'error');
        return;
      }
      const hist = parser.historyVerbose();
      const sim = new ChessRules();
      const built: AnalyzedMoveRecord[] = [];
      hist.forEach((m, idx) => {
        sim.makeUciMove(m.uci);
        built.push({
          ply: idx + 1,
          san: m.san,
          uci: m.uci,
          fenAfter: sim.fen(),
          evalWhiteCp: 0,
          scoreDisplay: '0.0',
        });
      });
      labRulesRef.current = parser;
      setLabMoves(built);
      setLabPly(built.length);
      setLabFen(parser.fen());
      setActiveTab('analysis');
      void runLabAnalysis(parser.fen());
    },
    [es, pushToast, runLabAnalysis],
  );

  // Handle cross-surface launch intents (e.g. from Home or Profile Game Archive)
  useEffect(() => {
    if (!arenaIntent) return;
    if (arenaIntent.tab === 'rush') {
      setActiveTab('rush');
    } else if (arenaIntent.tab === 'analysis') {
      setActiveTab('analysis');
      if (arenaIntent.pgn) {
        loadPgnIntoLab(arenaIntent.pgn);
      } else if (arenaIntent.fen) {
        const r = new ChessRules(arenaIntent.fen);
        labRulesRef.current = r;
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

    let result: 'win' | 'loss' | 'draw' = 'draw';
    if (status.winner) {
      result =
        playMode === 'friend'
          ? status.winner === 'w'
            ? 'win'
            : 'loss'
          : status.winner === playerColor
            ? 'win'
            : 'loss';
    }

    const playerMoveAccs = currentMoves
      .filter((m, idx) => {
        const isWhiteMove = idx % 2 === 0;
        return (
          m.classification &&
          (playMode === 'friend' ||
            (playerColor === 'w' ? isWhiteMove : !isWhiteMove))
        );
      })
      .map((m) => m.classification!.accuracy);

    const accuracy =
      playerMoveAccs.length > 0 ? computeAverageAccuracy(playerMoveAccs) : 82;

    const eloDelta =
      playMode === 'ai'
        ? calculateEloDelta(
            user.elo,
            botPreset.elo,
            result,
            user.gamesPlayed,
            user.ratingDeviation,
          )
        : 0;
    const xpEarned = result === 'win' ? 120 : result === 'draw' ? 75 : 45;

    const termination =
      forcedTermination ??
      (status.type === 'checkmate'
        ? es
          ? 'Jaque Mate'
          : 'Checkmate'
        : status.type === 'stalemate'
          ? es
            ? 'Ahogado'
            : 'Stalemate'
          : status.type === 'threefold'
            ? es
              ? 'Triple Repetición'
              : 'Threefold Repetition'
            : status.type === 'insufficient'
              ? es
                ? 'Material Insuficiente'
                : 'Insufficient Material'
              : es
                ? 'Tablas'
                : 'Draw');

    const pgn = rulesRef.current.pgn();
    const record: GameRecord = {
      id: `g_${Date.now()}`,
      playedAt: Date.now(),
      mode: playMode === 'ai' ? 'stockfish' : 'friend',
      playerColor,
      opponentName:
        playMode === 'ai'
          ? `Stockfish 19 (${es ? botPreset.labelEs : botPreset.labelEn})`
          : es
            ? 'Amigo (Local)'
            : 'Local Friend',
      opponentElo: playMode === 'ai' ? botPreset.elo : user.elo,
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
    addXp(xpEarned, playMode === 'ai' ? 'Stockfish 19' : 'Pass & Play');
    soundEngine.play(result === 'win' ? 'victory' : 'check');

    setGameOverModal({
      result,
      termination,
      accuracy,
      eloDelta,
      xpEarned,
      pgn,
    });
  };

  const finishMatchByTimeout = (flaggedColor: PieceColor) => {
    const winner: PieceColor = flaggedColor === 'w' ? 'b' : 'w';
    finalizeGame(
      { over: true, type: 'checkmate', winner },
      moves,
      es ? 'Tiempo Agotado' : 'Time Out',
    );
  };

  const triggerStockfishReply = async (currentMoves: AnalyzedMoveRecord[]) => {
    if (!matchActiveRef.current) return;
    setAiThinking(true);
    try {
      const currentFen = rulesRef.current.fen();
      const res = await stockfishService.getBotMove(currentFen, botPreset.elo);
      if (!matchActiveRef.current) return;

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
        if (playerColor === 'w') setBlackSec((s) => s + timeControl.incrementSeconds);
        else setWhiteSec((s) => s + timeControl.incrementSeconds);
      }

      const afterFen = rulesRef.current.fen();
      // Quick background eval so we know the best response for player's upcoming move
      let nextScore: EngineScore = res.lines[0]?.score ?? evalScore;
      let nextBest: string | null = null;
      try {
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
        });
        if (evalRes.lines[0]?.score) nextScore = evalRes.lines[0].score;
        nextBest = evalRes.bestMove;
      } catch {
        // fallback to previous score
      }

      prevEvalRef.current = { score: nextScore, bestMove: nextBest };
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

  const startMatch = () => {
    stockfishService.newGame();
    rulesRef.current = new ChessRules();
    gameSavedRef.current = false;
    matchActiveRef.current = true;

    const chosenColor: PieceColor =
      playMode === 'friend'
        ? 'w'
        : sidePref === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : sidePref;

    setPlayerColor(chosenColor);
    setOrientation(chosenColor);
    setFen(STARTING_FEN);
    setMoves([]);
    setViewPly(0);
    setArrows([]);
    setBadge(null);
    setGameOverModal(null);
    setEvalScore({ type: 'cp', value: 15 });
    prevEvalRef.current = { score: { type: 'cp', value: 15 }, bestMove: 'e2e4' };
    setWhiteSec(timeControl.baseSeconds);
    setBlackSec(timeControl.baseSeconds);
    setCoachMsg({
      title: 'Coach Nova · Stockfish 19',
      body:
        playMode === 'ai'
          ? es
            ? `Juegas con ${chosenColor === 'w' ? 'Blancas' : 'Negras'} contra Stockfish 19 (${botPreset.elo} ELO). ¡Domina el centro!`
            : `You play ${chosenColor === 'w' ? 'White' : 'Black'} vs Stockfish 19 (${botPreset.elo} ELO). Control the center!`
          : es
            ? 'Partida local contra un amigo. Las Blancas mueven primero.'
            : 'Local Pass & Play match started. White moves first.',
    });

    setInMatch(true);
    soundEngine.play('success');

    if (playMode === 'ai' && chosenColor === 'b') {
      setTimeout(() => {
        void triggerStockfishReply([]);
      }, 350);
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

    const moverColor = rulesRef.current.turn();
    const beforeSnapshot = { ...prevEvalRef.current };
    const beforeRules = rulesRef.current.clone();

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

    // Evaluate with Stockfish 19 for genuine move classification
    let scoreAfter: EngineScore = beforeSnapshot.score;
    let classification = undefined;
    if (coachEnabled && !status.over) {
      try {
        const evalRes = await stockfishService.analyze({
          fen: afterFen,
          depth: 9,
          multiPV: 1,
        });
        if (evalRes.lines[0]?.score) {
          scoreAfter = evalRes.lines[0].score;
        }
        classification = classifyMove({
          moverColor,
          playedUci: moved.uci,
          bestUci: beforeSnapshot.bestMove,
          scoreBeforeWhite: beforeSnapshot.score,
          scoreAfterWhite: scoreAfter,
          isTacticalStrike: Boolean(moved.captured || rulesRef.current.inCheck()),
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
        setCoachMsg({ ...commentary, color: classification.color });
        setBadge({
          square: moved.to,
          symbol: classification.symbol,
          color: classification.color,
        });
        if (classification.quality === 'brilliant') {
          soundEngine.play('brilliant');
        }
        setEvalScore(scoreAfter);
        prevEvalRef.current = { score: scoreAfter, bestMove: evalRes.bestMove };
      } catch {
        // Keep playing seamlessly even if worker busy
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

    if (playMode === 'friend' && autoFlipFriend) {
      setOrientation(rulesRef.current.turn());
    }

    if (playMode === 'ai' && rulesRef.current.turn() !== playerColor) {
      void triggerStockfishReply(updatedMoves);
    }
  };

  const handleCoachHint = async () => {
    if (aiThinking || gameOverModal) return;
    setCoachMsg({
      title: 'Stockfish 19',
      body: es ? 'Calculando mejor línea…' : 'Calculating best continuation…',
    });
    try {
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
            color: '#0ea5a4',
          },
        ]);
        setCoachMsg({
          title: es ? 'Sugerencia Stockfish 19' : 'Stockfish 19 Hint',
          body: `${bestSan.join(' ')} (${res.lines[0] ? formatEngineScore(res.lines[0].score) : ''})`,
          color: '#0ea5a4',
        });
        soundEngine.play('click');
      }
    } catch {
      pushToast(es ? 'Motor ocupado' : 'Engine busy', 'info');
    }
  };

  const handleUndo = () => {
    if (aiThinking || moves.length === 0 || gameOverModal) return;
    const pliesToUndo =
      playMode === 'ai' && rulesRef.current.turn() === playerColor && moves.length >= 2
        ? 2
        : 1;
    for (let i = 0; i < pliesToUndo; i++) {
      rulesRef.current.undo();
    }
    const nextMoves = moves.slice(0, moves.length - pliesToUndo);
    setMoves(nextMoves);
    setViewPly(nextMoves.length);
    setFen(rulesRef.current.fen());
    setArrows([]);
    setBadge(null);
    soundEngine.play('click');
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
      adjustElo(finalScore * 4);
    }
    soundEngine.play(isRecord ? 'victory' : 'click');
    setRushSummary({ reason, score: finalScore, xp, isRecord });
  };

  const handleRushMove = (from: string, to: string, promo?: PromotionPiece) => {
    if (!rushRunning || rushLocked || rushQueue.length === 0) return;
    const p = rushQueue[rushScore % rushQueue.length];
    const uci = `${from}${to}${promo || ''}`;
    const expected = p.moves[rushStep];

    if (uci === expected || uci.slice(0, 4) === expected) {
      const r = new ChessRules(rushFen);
      r.makeUciMove(expected);
      setRushFen(r.fen());
      setRushLastMove({ from, to });
      setRushBadge({ square: to, symbol: '!', color: '#2f855a' });
      soundEngine.play('success');

      const nextStep = rushStep + 1;
      setRushStep(nextStep);

      if (nextStep < p.moves.length) {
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
        const nextScore = rushScore + 1;
        setRushScore(nextScore);
        setRushLocked(true);
        setTimeout(() => loadRushPuzzle(rushQueue, nextScore), 380);
      }
    } else {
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
    const targetFen = ply === 0 ? STARTING_FEN : labMoves[ply - 1].fenAfter;
    setLabFen(targetFen);
    void runLabAnalysis(targetFen);
  };

  const handleLabMove = (from: string, to: string, promo?: PromotionPiece) => {
    const r = new ChessRules(labFen);
    const moved = r.makeMove(from, to, promo);
    if (!moved) return;
    soundEngine.play(moved.captured ? 'capture' : 'move');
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
      labRulesRef.current = r;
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

  // Derived board state for active match (supports stepping through history!)
  const displayedFen =
    viewPly === 0 ? STARTING_FEN : moves[viewPly - 1]?.fenAfter ?? fen;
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

  const playerAccuracies = moves
    .filter((m, idx) => {
      const isW = idx % 2 === 0;
      return (
        m.classification &&
        (playMode === 'friend' || (playerColor === 'w' ? isW : !isW))
      );
    })
    .map((m) => m.classification!.accuracy);
  const liveAccuracy = computeAverageAccuracy(playerAccuracies);

  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const liveTurn = rulesRef.current.turn();

  const labBestArrow: BoardArrow[] = useMemo(() => {
    const topMove = labLines[0]?.pv[0];
    if (!topMove || topMove.length < 4) return [];
    return [{ from: topMove.slice(0, 2), to: topMove.slice(2, 4), color: '#2f855a' }];
  }, [labLines]);

  return (
    <div className="eq-stack-lg eq-animate-in">
      {/* Sub-mode Pill Navigation */}
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="eq-scroll-pills">
          <button
            id="arena-tab-play"
            type="button"
            className={`eq-pill ${activeTab === 'play' ? 'eq-pill--active' : ''}`}
            onClick={() => setActiveTab('play')}
          >
            <Swords size={15} />
            {es ? 'Jugar Partida' : 'Play Match'}
          </button>
          <button
            id="arena-tab-online"
            type="button"
            className={`eq-pill ${activeTab === 'online' ? 'eq-pill--active' : ''}`}
            onClick={() => setActiveTab('online')}
          >
            <Globe size={15} />
            {es ? 'Online Amigo' : 'Online Friend'}
          </button>
          <button
            id="arena-tab-rush"
            type="button"
            className={`eq-pill ${activeTab === 'rush' ? 'eq-pill--active' : ''}`}
            onClick={() => setActiveTab('rush')}
          >
            <Flame size={15} />
            {t(user.locale, 'puzzleRush')}
          </button>
          <button
            id="arena-tab-analysis"
            type="button"
            className={`eq-pill ${activeTab === 'analysis' ? 'eq-pill--active' : ''}`}
            onClick={() => setActiveTab('analysis')}
          >
            <Microscope size={15} />
            {t(user.locale, 'analysisLab')}
          </button>
        </div>

        <span className="eq-badge eq-badge--forest">
          <Cpu size={13} />
          {engineStatus === 'ready'
            ? t(user.locale, 'stockfishReady')
            : t(user.locale, 'stockfishLoading')}
        </span>
      </div>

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
          {/* Editorial Match Configurator — Directly inspired by Screen 3 of Visual References 2 & 3! */}
          <div className="eq-col-7 eq-card" style={{ padding: 0, overflow: 'hidden' }}>
            {/* Top Deep Forest Hero Banner with Robotic Hand & Walnut Board */}
            <div style={{ position: 'relative', background: 'var(--bg-hero)' }}>
              <img
                src={aiMatchImg}
                alt="Stockfish AI chess match"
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
                  top: 16,
                  left: 18,
                  right: 18,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span
                  className="eq-badge"
                  style={{ background: 'rgba(22,41,33,0.75)', color: '#ffffff', backdropFilter: 'blur(6px)' }}
                >
                  {playMode === 'ai'
                    ? t(user.locale, 'playVsAi')
                    : t(user.locale, 'playVsFriend')}
                </span>
                <div className="eq-row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`eq-pill ${playMode === 'ai' ? 'eq-pill--active' : ''}`}
                    style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                    onClick={() => setPlayMode('ai')}
                  >
                    <Cpu size={13} /> Stockfish 19
                  </button>
                  <button
                    type="button"
                    className={`eq-pill ${playMode === 'friend' ? 'eq-pill--active' : ''}`}
                    style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                    onClick={() => setPlayMode('friend')}
                  >
                    <Users size={13} /> {es ? 'Amigo' : 'Friend'}
                  </button>
                </div>
              </div>
            </div>

            {/* Settings Pills ("Adjust the setting" from Reference 3) */}
            <div style={{ padding: 24 }} className="eq-stack">
              <div className="eq-row" style={{ gap: 8 }}>
                <Sliders size={18} color="var(--eq-forest-700)" />
                <h2 style={{ fontSize: '1.2rem' }}>{t(user.locale, 'adjustSetting')}</h2>
              </div>

              {playMode === 'ai' && (
                <div>
                  <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                    {es ? 'Nivel Stockfish 19' : 'Stockfish 19 Strength'}
                  </div>
                  <div className="eq-wrap-pills">
                    {BOT_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`eq-pill ${botPreset.id === preset.id ? 'eq-pill--active' : ''}`}
                        onClick={() => {
                          setBotPreset(preset);
                          soundEngine.play('click');
                        }}
                      >
                        {es ? preset.labelEs : preset.labelEn}
                        <span className="eq-mono" style={{ opacity: 0.8, fontSize: '0.75rem' }}>
                          {preset.elo}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                  {es ? 'Control de Tiempo' : 'Time Control'}
                </div>
                <div className="eq-wrap-pills">
                  {TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      className={`eq-pill ${timeControl.id === tc.id ? 'eq-pill--active' : ''}`}
                      onClick={() => {
                        setTimeControl(tc);
                        soundEngine.play('click');
                      }}
                    >
                      <Clock size={14} />
                      {tc.id === '0+0' ? t(user.locale, 'unlimited') : tc.label}
                    </button>
                  ))}
                </div>
              </div>

              {playMode === 'ai' ? (
                <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                      {es ? 'Tu Color' : 'Your Side'}
                    </div>
                    <div className="eq-row" style={{ gap: 8 }}>
                      {(['w', 'b', 'random'] as const).map((side) => (
                        <button
                          key={side}
                          type="button"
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

                  <label
                    className="eq-row"
                    style={{
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      paddingTop: 18,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={coachEnabled}
                      onChange={(e) => setCoachEnabled(e.target.checked)}
                    />
                    {es ? 'Evaluación Coach en vivo' : 'Live Stockfish Coach'}
                  </label>
                </div>
              ) : (
                <label
                  className="eq-row"
                  style={{ fontSize: '0.86rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={autoFlipFriend}
                    onChange={(e) => setAutoFlipFriend(e.target.checked)}
                  />
                  {es
                    ? 'Girar tablero automáticamente en cada turno'
                    : 'Auto-flip board after each turn'}
                </label>
              )}

              {/* Signature Deep Forest Bottom CTA Block (Reference 3) */}
              <div className="eq-card eq-card--forest" style={{ padding: 20, marginTop: 6 }}>
                <p
                  style={{
                    fontSize: '0.86rem',
                    color: 'var(--text-on-hero-muted)',
                    marginBottom: 14,
                  }}
                >
                  {es
                    ? 'Domina el ajedrez más rápido con Stockfish 19 WASM ejecutándose directamente en tu navegador, sin servidores ni latencia.'
                    : 'Master chess faster with Stockfish 19 WASM running directly on your device — zero servers, instant tactical feedback.'}
                </p>
                <button
                  id="arena-start-match-btn"
                  type="button"
                  className="eq-btn eq-btn--hero-outline"
                  onClick={startMatch}
                >
                  <span>{t(user.locale, 'playTheGame')}</span>
                  <ArrowRight size={19} />
                </button>
              </div>
            </div>
          </div>

          {/* Right: Quick Tips & Modes */}
          <div className="eq-col-5 eq-stack">
            <div className="eq-card eq-stack-sm">
              <span className="eq-badge eq-badge--forest" style={{ alignSelf: 'flex-start' }}>
                STOCKFISH 19 NNUE
              </span>
              <h3 style={{ fontSize: '1.15rem' }}>
                {es ? 'Análisis Profesional en tu Dispositivo' : 'Pro Engine On-Device'}
              </h3>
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
                    : 'Real move classification (!!, !, ✓, ?!, ?, ??) computed from centipawn & win-% delta.'}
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
              <h3 style={{ fontSize: '1rem' }}>
                {es ? '¿Buscas adrenalina rápida?' : 'Want a fast tactical warmup?'}
              </h3>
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
                <Flame size={15} />
                {t(user.locale, 'puzzleRush')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ACTIVE LIVE MATCH STAGE ==================== */}
      {activeTab === 'play' && inMatch && (
        <div className="eq-grid-12">
          {/* Board + Player Bars + Golden Clock Pills (Reference 1!) */}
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
                      ? `Stockfish 19 · ${botPreset.elo}`
                      : topColor === 'w'
                        ? t(user.locale, 'white')
                        : t(user.locale, 'black')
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
                clockSeconds={timeControl.baseSeconds > 0 ? (topColor === 'w' ? whiteSec : blackSec) : null}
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
                    boardTheme={user.boardTheme}
                    showCoordinates={user.showCoordinates}
                    lastMove={displayedLastMove}
                    arrows={arrows}
                    badge={viewPly === moves.length ? badge : null}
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
                      ? `Stockfish 19 · ${botPreset.elo}`
                      : bottomColor === 'w'
                        ? t(user.locale, 'white')
                        : t(user.locale, 'black')
                }
                subtitle={
                  bottomColor === playerColor
                    ? `ELO ${user.elo}`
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
                  <div className="eq-display-kicker" style={{ color: 'var(--eq-forest-700)' }}>
                    COACH NOVA · STOCKFISH 19
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '1.02rem', marginTop: 2 }}>
                    {coachMsg.title}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="eq-display-kicker">{t(user.locale, 'accuracy')}</div>
                  <div className="eq-mono" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--eq-forest-700)' }}>
                    {playerAccuracies.length > 0 ? `${liveAccuracy}%` : '--%'}
                  </div>
                </div>
              </div>

              <div
                className="eq-card eq-card--subtle"
                style={{
                  padding: 14,
                  fontSize: '0.88rem',
                  borderLeft: coachMsg.color ? `4px solid ${coachMsg.color}` : undefined,
                }}
              >
                {coachMsg.body}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                <button
                  type="button"
                  id="arena-hint-btn"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  disabled={aiThinking || Boolean(gameOverModal)}
                  onClick={() => void handleCoachHint()}
                >
                  <Lightbulb size={15} /> {t(user.locale, 'bestMove')}
                </button>
                <button
                  type="button"
                  id="arena-undo-btn"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  disabled={aiThinking || moves.length === 0 || Boolean(gameOverModal)}
                  onClick={handleUndo}
                >
                  <Undo2 size={15} /> {t(user.locale, 'undo')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                >
                  <RefreshCw size={15} /> {t(user.locale, 'flipBoard')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--danger eq-btn--sm"
                  disabled={Boolean(gameOverModal)}
                  onClick={() =>
                    finalizeGame(
                      {
                        over: true,
                        type: 'checkmate',
                        winner: rulesRef.current.turn() === 'w' ? 'b' : 'w',
                      },
                      moves,
                      es ? 'Abandono' : 'Resignation',
                    )
                  }
                >
                  <Flag size={15} /> {t(user.locale, 'resign')}
                </button>
              </div>

              <button
                type="button"
                className="eq-btn eq-btn--ghost eq-btn--sm eq-btn--full"
                onClick={() => {
                  matchActiveRef.current = false;
                  setInMatch(false);
                }}
              >
                <Sliders size={14} /> {es ? 'Cambiar ajustes / Nueva partida' : 'Match setup / New game'}
              </button>
            </div>

            <MoveHistoryPanel
              moves={moves}
              activePly={viewPly}
              locale={user.locale}
              onSelectPly={setViewPly}
              onCopyPgn={() => copyText(rulesRef.current.pgn(), 'PGN')}
              onCopyFen={() => copyText(displayedFen, 'FEN')}
            />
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
              <Flame size={34} color="#ffffff" />
            </div>
            <h2 style={{ fontSize: '1.9rem' }}>PUZZLE RUSH</h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-on-hero-muted)', maxWidth: 420 }}>
              {es
                ? 'Resuelve el máximo número de tácticas en 3 minutos con 3 vidas. ¡La dificultad sube con cada acierto!'
                : 'Solve as many escalating tactical puzzles as you can in 3 minutes with 3 lives.'}
            </p>
            <div className="eq-row" style={{ gap: 14 }}>
              <div
                style={{
                  padding: '12px 22px',
                  borderRadius: 18,
                  background: 'rgba(255,255,255,0.1)',
                }}
              >
                <div style={{ fontSize: '0.7rem', opacity: 0.78, textTransform: 'uppercase', fontWeight: 700 }}>
                  {es ? 'Récord' : 'Best Score'}
                </div>
                <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--eq-gold-400)' }}>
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
                <div style={{ fontSize: '0.7rem', opacity: 0.78, textTransform: 'uppercase', fontWeight: 700 }}>
                  Bonus
                </div>
                <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 800 }}>
                  +20 XP
                </div>
              </div>
            </div>
            <button
              id="start-puzzle-rush-btn"
              type="button"
              className="eq-btn eq-btn--coral eq-btn--lg"
              style={{ minWidth: 240, marginTop: 6 }}
              onClick={startRush}
            >
              {es ? 'Iniciar Puzzle Rush' : 'Start Puzzle Rush'} <ArrowRight size={18} />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'rush' && rushRunning && rushQueue.length > 0 && (() => {
        const curP = rushQueue[rushScore % rushQueue.length];
        const sideToMove = new ChessRules(curP.fen).turn();
        return (
          <div className="eq-grid-12">
            <div className="eq-col-7" style={{ maxWidth: 500, width: '100%', margin: '0 auto' }}>
              <ChessBoard
                fen={rushFen}
                orientation={sideToMove}
                allowedColor={sideToMove}
                interactive={!rushLocked}
                boardTheme={user.boardTheme}
                showCoordinates={user.showCoordinates}
                lastMove={rushLastMove}
                badge={rushBadge}
                onMove={handleRushMove}
              />
            </div>

            <div className="eq-col-5 eq-card eq-stack">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                  <div className="eq-display-kicker">{es ? 'Tiempo' : 'Time'}</div>
                  <div className="eq-mono" style={{ fontSize: '1.3rem', fontWeight: 800, color: rushTime <= 20 ? 'var(--eq-blunder)' : 'var(--eq-gold-600)' }}>
                    {formatClock(rushTime)}
                  </div>
                </div>
                <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                  <div className="eq-display-kicker">{es ? 'Racha' : 'Score'}</div>
                  <div className="eq-mono" style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--eq-best)' }}>
                    {rushScore}
                  </div>
                </div>
                <div className="eq-card eq-card--subtle" style={{ padding: 12, textAlign: 'center' }}>
                  <div className="eq-display-kicker">{es ? 'Vidas' : 'Lives'}</div>
                  <div className="eq-row" style={{ justifyContent: 'center', gap: 3, marginTop: 4 }}>
                    {[0, 1, 2].map((i) => (
                      <Heart
                        key={i}
                        size={16}
                        fill={i < rushLives ? 'var(--eq-blunder)' : 'none'}
                        color={i < rushLives ? 'var(--eq-blunder)' : 'var(--text-muted)'}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="eq-card eq-card--subtle" style={{ padding: 16 }}>
                <div className="eq-row-between" style={{ marginBottom: 6 }}>
                  <span className="eq-badge eq-badge--coral">
                    {sideToMove === 'w'
                      ? es
                        ? 'Juegan Blancas'
                        : 'White to Move'
                      : es
                        ? 'Juegan Negras'
                        : 'Black to Move'}
                  </span>
                  <span className="eq-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    ELO {curP.elo}
                  </span>
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  {es ? '¡Encuentra la combinación ganadora!' : 'Spot the winning tactic!'}
                </div>
              </div>

              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--full"
                onClick={() => endRush(es ? 'Sesión finalizada' : 'Session ended', rushScore)}
              >
                {es ? 'Terminar Sprint' : 'Finish Sprint'}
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
                    arrows={labBestArrow}
                    onMove={handleLabMove}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="eq-col-5 eq-stack">
            <div className="eq-card eq-stack">
              <div className="eq-row-between">
                <div>
                  <span className="eq-display-kicker" style={{ color: 'var(--eq-forest-700)' }}>
                    STOCKFISH 19 MULTIPV
                  </span>
                  <h3 style={{ fontSize: '1.1rem', marginTop: 2 }}>
                    {es ? 'Top 3 Líneas del Motor' : 'Top 3 Engine Lines'}
                  </h3>
                </div>
                <span className="eq-badge eq-badge--forest eq-mono">
                  {labBusy ? `d${labDepth}…` : `depth ${labDepth}`}
                </span>
              </div>

              <div className="eq-stack-sm" style={{ gap: 8 }}>
                {labLines.length === 0 ? (
                  <div className="eq-card eq-card--subtle" style={{ padding: 12, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                    {es ? 'Analizando posición con Stockfish 19…' : 'Analyzing position with Stockfish 19…'}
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
                            fontWeight: 800,
                            background: 'var(--eq-forest-700)',
                            color: '#ffffff',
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
                  <RefreshCw size={14} /> {t(user.locale, 'flipBoard')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => setLabImportOpen(true)}
                >
                  <Upload size={14} /> FEN / PGN
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--ghost eq-btn--sm"
                  onClick={() => {
                    labRulesRef.current = new ChessRules();
                    setLabMoves([]);
                    setLabPly(0);
                    setLabFen(STARTING_FEN);
                    void runLabAnalysis(STARTING_FEN);
                  }}
                >
                  <RotateCcw size={14} /> {es ? 'Inicio' : 'Reset'}
                </button>
              </div>
            </div>

            <MoveHistoryPanel
              moves={labMoves}
              activePly={labPly}
              locale={user.locale}
              onSelectPly={selectLabPly}
              onCopyFen={() => copyText(labFen, 'FEN')}
            />
          </div>
        </div>
      )}

      {/* ==================== MODALS ==================== */}
      {/* Game Over Modal */}
      <Modal
        open={Boolean(gameOverModal)}
        onClose={() => setGameOverModal(null)}
        title={
          gameOverModal?.result === 'win'
            ? es
              ? '¡Victoria!'
              : 'Victory!'
            : gameOverModal?.result === 'draw'
              ? es
                ? 'Tablas'
                : 'Draw'
              : es
                ? 'Fin de la Partida'
                : 'Game Over'
        }
      >
        {gameOverModal && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            <div className="eq-badge eq-badge--forest" style={{ alignSelf: 'center' }}>
              {gameOverModal.termination}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">{t(user.locale, 'accuracy')}</div>
                <div className="eq-mono" style={{ fontSize: '1.35rem', fontWeight: 800 }}>
                  {gameOverModal.accuracy}%
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">ELO</div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 800,
                    color:
                      gameOverModal.eloDelta >= 0
                        ? 'var(--eq-best)'
                        : 'var(--eq-blunder)',
                  }}
                >
                  {gameOverModal.eloDelta >= 0
                    ? `+${gameOverModal.eloDelta}`
                    : gameOverModal.eloDelta}
                </div>
              </div>
              <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                <div className="eq-display-kicker">XP</div>
                <div className="eq-mono" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--eq-gold-600)' }}>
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
                  setGameOverModal(null);
                  loadPgnIntoLab(pgn);
                }}
              >
                <Microscope size={16} />
                {t(user.locale, 'reviewGame')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--full"
                onClick={() => {
                  setGameOverModal(null);
                  startMatch();
                }}
              >
                {es ? 'Jugar Revancha' : 'Rematch'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Puzzle Rush Summary Modal */}
      <Modal
        open={Boolean(rushSummary)}
        onClose={() => setRushSummary(null)}
        title={rushSummary?.reason || 'Puzzle Rush'}
      >
        {rushSummary && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            {rushSummary.isRecord && (
              <span className="eq-badge eq-badge--gold" style={{ alignSelf: 'center' }}>
                {es ? '¡NUEVO RÉCORD PERSONAL!' : 'NEW PERSONAL RECORD!'}
              </span>
            )}
            <div className="eq-grid-2" style={{ gap: 10 }}>
              <div className="eq-card eq-card--subtle">
                <div className="eq-display-kicker">{es ? 'Resueltos' : 'Solved'}</div>
                <div className="eq-mono" style={{ fontSize: '1.8rem', fontWeight: 800 }}>
                  {rushSummary.score}
                </div>
              </div>
              <div className="eq-card eq-card--subtle">
                <div className="eq-display-kicker">XP</div>
                <div className="eq-mono" style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--eq-best)' }}>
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
                {es ? 'Reintentar' : 'Play Again'}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline"
                onClick={() => setRushSummary(null)}
              >
                {es ? 'Cerrar' : 'Close'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* FEN / PGN Import Modal for Stockfish Lab */}
      <Modal
        open={labImportOpen}
        onClose={() => setLabImportOpen(false)}
        title={es ? 'Importar FEN o PGN' : 'Import FEN or PGN'}
      >
        <div className="eq-stack">
          <textarea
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
          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--full"
            onClick={handleLabImport}
          >
            {es ? 'Analizar con Stockfish 19' : 'Analyze with Stockfish 19'}
          </button>
        </div>
      </Modal>
    </div>
  );
};

const PlayerStrip: React.FC<{
  name: string;
  subtitle: string;
  captured: string[];
  advantage: number;
  clockSeconds: number | null;
  isTurn: boolean;
}> = ({ name, subtitle, captured, advantage, clockSeconds, isTurn }) => {
  const lowClock = clockSeconds !== null && clockSeconds <= 20;
  return (
    <div
      className="eq-row-between"
      style={{
        padding: '10px 14px',
        borderRadius: 16,
        background: 'var(--bg-surface)',
        border: `1.5px solid ${isTurn ? 'var(--eq-forest-700)' : 'var(--border-subtle)'}`,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div className="eq-row" style={{ gap: 8 }}>
          <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>{name}</span>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {subtitle}
          </span>
        </div>
        <div
          style={{
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
            minHeight: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 3,
          }}
        >
          {captured.slice(0, 12).map((p, idx) => (
            <span key={idx} style={{ lineHeight: 1 }}>
              {PIECE_UNICODE[p] || ''}
            </span>
          ))}
          {advantage > 0 && (
            <span className="eq-mono" style={{ fontSize: '0.72rem', fontWeight: 700, marginLeft: 4 }}>
              +{advantage}
            </span>
          )}
        </div>
      </div>

      {clockSeconds !== null && (
        <div
          className={`eq-clock-pill ${
            lowClock
              ? 'eq-clock-pill--low'
              : isTurn
                ? 'eq-clock-pill--active'
                : ''
          }`}
        >
          <Clock size={14} />
          {formatClock(clockSeconds)}
        </div>
      )}
    </div>
  );
};
