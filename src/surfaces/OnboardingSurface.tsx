import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules } from '../core/chess/ChessRules';
import type {
  BoardArrow,
  DiagnosticTest,
  ExperienceLevel,
  MethodologyId,
  PieceColor,
  PromotionPiece,
  SquareBadge,
} from '../core/storage/types';
import {
  countPlayerPlies,
  createInitialGlicko2State,
  deriveInitialSkills,
  evaluatePlacementAttempt,
  EXPERIENCE_OPTIONS,
  finalizePlacement,
  getExperienceOption,
  getFenTurn,
  MAX_PLACEMENT_PUZZLES,
  MAX_TRIES_PER_MOVE,
  MIN_PLACEMENT_PUZZLES,
  selectNextPlacementPuzzle,
  shouldStopPlacement,
  updateGlicko2,
  type Glicko2State,
  type PlacementResponse,
  type PlacementSummary,
} from '../core/training/PlacementEngine';
import { getPlayerTier } from '../core/training/RatingEngine';
import brandIcon from '../assets/brand-icon.png';
import heroPiecesImg from '../assets/hero-pieces.jpg';
import { DIAGNOSTIC_TESTS } from '../data/diagnostic';
import { METHODOLOGIES } from '../data/methodologies';
import { useApp } from '../state/AppContext';

type OnboardingStage = 'welcome' | 'test' | 'summary';

interface RevealState {
  outcome: 'clean' | 'partial' | 'miss';
  title: string;
  explanation: string;
  scoreAwarded: number;
}

export const OnboardingSurface: React.FC = () => {
  const { user, updateUser, setLocale, addXp } = useApp();
  const es = user.locale === 'es';

  const [stage, setStage] = useState<OnboardingStage>('welcome');
  const [name, setName] = useState<string>(
    user.name === 'Player' ? '' : user.name,
  );
  const [experience, setExperience] = useState<ExperienceLevel>('beginner');
  const [vibe, setVibe] = useState<MethodologyId>(user.preferredMethodology);

  // Adaptive CAT / Glicko-2 state
  const [glickoState, setGlickoState] = useState<Glicko2State>(() =>
    createInitialGlicko2State('beginner'),
  );
  const [history, setHistory] = useState<PlacementResponse[]>([]);
  const [currentPuzzle, setCurrentPuzzle] = useState<DiagnosticTest>(
    DIAGNOSTIC_TESTS[0],
  );
  const [puzzleStartMs, setPuzzleStartMs] = useState<number>(0);
  const [summary, setSummary] = useState<PlacementSummary | null>(null);
  const [usedQuickStart, setUsedQuickStart] = useState<boolean>(false);

  // Per-puzzle board state
  const [fen, setFen] = useState<string>(DIAGNOSTIC_TESTS[0].fen);
  const [moveIdx, setMoveIdx] = useState<number>(0);
  const [triesUsedOnMove, setTriesUsedOnMove] = useState<number>(0);
  const [wrongMovesTotal, setWrongMovesTotal] = useState<number>(0);
  const [pliesCompleted, setPliesCompleted] = useState<number>(0);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [feedback, setFeedback] = useState<string>('');
  const [locked, setLocked] = useState<boolean>(false);
  const [reveal, setReveal] = useState<RevealState | null>(null);

  // Keep latest next-step callback for the "Next Position" button after reveal
  const pendingNextRef = useRef<{
    nextState: Glicko2State;
    nextHistory: PlacementResponse[];
  } | null>(null);

  const selectedMethod = useMemo(
    () => METHODOLOGIES.find((m) => m.id === vibe) ?? METHODOLOGIES[0],
    [vibe],
  );
  const selectedExperience = useMemo(
    () => getExperienceOption(experience),
    [experience],
  );

  const playerSide: PieceColor = useMemo(
    () => getFenTurn(currentPuzzle.fen),
    [currentPuzzle.fen],
  );

  const buildBlindPrompt = (side: PieceColor, plies: number): string => {
    const sideLabel =
      side === 'w' ? (es ? 'Juegan las Blancas' : 'White to move') : es ? 'Juegan las Negras' : 'Black to move';
    if (es) {
      return `${sideLabel}. Encuentra la mejor jugada${plies > 1 ? ' (secuencia táctica)' : ''}. Tienes ${MAX_TRIES_PER_MOVE} intentos por jugada — acertar al primer intento da crédito completo.`;
    }
    return `${sideLabel}. Find the strongest move${plies > 1 ? ' (multi-move sequence)' : ''}. You have ${MAX_TRIES_PER_MOVE} tries per move — solving on the 1st try awards full credit.`;
  };

  const loadPuzzle = (puzzle: DiagnosticTest) => {
    const side = getFenTurn(puzzle.fen);
    const totalPlies = countPlayerPlies(puzzle.solution);
    setCurrentPuzzle(puzzle);
    setFen(puzzle.fen);
    setMoveIdx(0);
    setTriesUsedOnMove(0);
    setWrongMovesTotal(0);
    setPliesCompleted(0);
    setLastMove(null);
    setArrows([]);
    setBadge(null);
    setReveal(null);
    setFeedback(buildBlindPrompt(side, totalPlies));
    setLocked(false);
    setPuzzleStartMs(Date.now());
    pendingNextRef.current = null;
  };

  const commitProfileToStore = (
    finalSummary: PlacementSummary,
    quickStart: boolean,
  ) => {
    const cleanName = name.trim() || (es ? 'Jugador' : 'Player');
    const scores: Record<MethodologyId, number> = {
      tactical: 74,
      traps: 72,
      positional: 70,
      woodpecker: 76,
    };
    scores[vibe] = 96;

    if (finalSummary.skills.tactics >= 52) {
      scores.tactical = Math.min(98, scores.tactical + 12);
      scores.woodpecker = Math.min(95, scores.woodpecker + 8);
    } else {
      scores.woodpecker = Math.min(94, scores.woodpecker + 12);
      scores.traps = Math.min(92, scores.traps + 8);
    }

    updateUser((prev) => ({
      ...prev,
      name: cleanName,
      elo: finalSummary.gameElo,
      ratingDeviation: finalSummary.gameRd,
      puzzleRating: quickStart ? undefined : finalSummary.puzzleRating,
      eloHistory: [finalSummary.gameElo],
      preferredMethodology: vibe,
      methodologyScores: scores,
      skills: finalSummary.skills,
    }));

    setSummary(finalSummary);
    setUsedQuickStart(quickStart);
    soundEngine.play('victory');
    setStage('summary');
  };

  const startAdaptiveTest = () => {
    const initial = createInitialGlicko2State(experience);
    const firstPuzzle =
      selectNextPlacementPuzzle(DIAGNOSTIC_TESTS, initial, []) ??
      DIAGNOSTIC_TESTS[0];
    setGlickoState(initial);
    setHistory([]);
    setSummary(null);
    setUsedQuickStart(false);
    loadPuzzle(firstPuzzle);
    soundEngine.play('success');
    setStage('test');
  };

  const handleQuickStart = () => {
    const opt = getExperienceOption(experience);
    const quickSummary: PlacementSummary = {
      gameElo: opt.quickStartGameElo,
      gameRd: 260,
      puzzleRating: opt.puzzlePrior,
      puzzleRd: 310,
      volatility: 0.06,
      confidencePercent: 35,
      totalPuzzles: 0,
      cleanSolves: 0,
      partialSolves: 0,
      misses: 0,
      avgSolveTimeSec: 0,
      skills: deriveInitialSkills(opt.quickStartGameElo, opt.puzzlePrior, []),
    };
    commitProfileToStore(quickSummary, true);
  };

  const proceedToNextOrFinish = (
    nextState: Glicko2State,
    nextHistory: PlacementResponse[],
  ) => {
    const remaining = DIAGNOSTIC_TESTS.length - nextHistory.length;
    if (shouldStopPlacement(nextHistory.length, nextState.rd, remaining)) {
      const finalSummary = finalizePlacement(
        experience,
        nextState,
        nextHistory,
      );
      commitProfileToStore(finalSummary, false);
      return;
    }

    const nextPuzzle = selectNextPlacementPuzzle(
      DIAGNOSTIC_TESTS,
      nextState,
      nextHistory,
    );
    if (!nextPuzzle) {
      const finalSummary = finalizePlacement(
        experience,
        nextState,
        nextHistory,
      );
      commitProfileToStore(finalSummary, false);
      return;
    }

    loadPuzzle(nextPuzzle);
  };

  const finishCurrentPuzzle = (params: {
    solved: boolean;
    skipped: boolean;
    completedPlies: number;
    totalWrong: number;
    showSolutionArrowUci?: string;
  }) => {
    const solveTimeSec = Math.max(
      1,
      Math.round((Date.now() - puzzleStartMs) / 1000),
    );
    const evaluated = evaluatePlacementAttempt({
      puzzle: currentPuzzle,
      solved: params.solved,
      skipped: params.skipped,
      playerPliesCompleted: params.completedPlies,
      wrongMoves: params.totalWrong,
      solveTimeSec,
    });

    const response: PlacementResponse = {
      puzzleId: currentPuzzle.id,
      puzzleRating: currentPuzzle.rating,
      puzzleRd: currentPuzzle.rd,
      effectiveRating: evaluated.effectiveRating,
      skill: currentPuzzle.skill,
      motif: currentPuzzle.motif,
      color: getFenTurn(currentPuzzle.fen),
      solved: params.solved,
      skipped: params.skipped,
      playerPliesTotal: countPlayerPlies(currentPuzzle.solution),
      playerPliesCompleted: params.completedPlies,
      wrongMoves: params.totalWrong,
      solveTimeSec,
      medianTimeSec: currentPuzzle.medianTimeSec,
      score: evaluated.score,
    };

    const nextHistory = [...history, response];
    const nextState = updateGlicko2(glickoState, [
      {
        opponentRating: response.effectiveRating,
        opponentRd: response.puzzleRd,
        score: response.score,
      },
    ]);

    setHistory(nextHistory);
    setGlickoState(nextState);
    setLocked(true);

    if (params.showSolutionArrowUci && params.showSolutionArrowUci.length >= 4) {
      setArrows([
        {
          from: params.showSolutionArrowUci.slice(0, 2),
          to: params.showSolutionArrowUci.slice(2, 4),
          color: '#2f855a',
        },
      ]);
    }

    const outcome: RevealState['outcome'] =
      params.solved && params.totalWrong === 0 && !params.skipped
        ? 'clean'
        : evaluated.score > 0
          ? 'partial'
          : 'miss';

    setReveal({
      outcome,
      title: currentPuzzle.title[user.locale],
      explanation: currentPuzzle.explanation[user.locale],
      scoreAwarded: evaluated.score,
    });

    pendingNextRef.current = { nextState, nextHistory };
  };

  const handleDiagMove = (
    from: string,
    to: string,
    promotion?: PromotionPiece,
  ) => {
    if (locked) return;
    const uci = `${from}${to}${promotion || ''}`;
    const expected = currentPuzzle.solution[moveIdx];
    const requiresExactPromo = expected.length === 5;
    const isCorrect = requiresExactPromo
      ? uci === expected
      : uci === expected || uci.slice(0, 4) === expected;

    if (isCorrect) {
      const rules = new ChessRules(fen);
      rules.makeUciMove(expected);
      setFen(rules.fen());
      setLastMove({ from, to });
      setArrows([]);
      const isCleanPly = triesUsedOnMove === 0;
      setBadge({
        square: to,
        symbol: isCleanPly ? '!' : '✓',
        color: isCleanPly ? '#2f855a' : '#d97706',
      });
      soundEngine.play(isCleanPly ? 'success' : 'move');

      const nextPliesCompleted = pliesCompleted + 1;
      setPliesCompleted(nextPliesCompleted);
      const nextStepIdx = moveIdx + 1;
      setMoveIdx(nextStepIdx);
      setTriesUsedOnMove(0);

      if (nextStepIdx < currentPuzzle.solution.length) {
        setLocked(true);
        setFeedback(
          es
            ? '¡Buen comienzo! El rival responde… completa la secuencia.'
            : 'Strong move! Opponent replies… finish the sequence.',
        );
        setTimeout(() => {
          const reply = currentPuzzle.solution[nextStepIdx];
          rules.makeUciMove(reply);
          setFen(rules.fen());
          setLastMove({ from: reply.slice(0, 2), to: reply.slice(2, 4) });
          setBadge(null);
          setMoveIdx(nextStepIdx + 1);
          setLocked(false);
          soundEngine.play('capture');
        }, 480);
      } else {
        finishCurrentPuzzle({
          solved: true,
          skipped: false,
          completedPlies: nextPliesCompleted,
          totalWrong: wrongMovesTotal,
        });
      }
    } else {
      const nextTries = triesUsedOnMove + 1;
      const nextTotalWrong = wrongMovesTotal + 1;
      setTriesUsedOnMove(nextTries);
      setWrongMovesTotal(nextTotalWrong);
      soundEngine.play('error');
      setBadge({ square: to, symbol: '?', color: '#d64545' });

      if (nextTries < MAX_TRIES_PER_MOVE) {
        const remainingTries = MAX_TRIES_PER_MOVE - nextTries;
        setFeedback(
          es
            ? `No es la mejor jugada. Te queda ${remainingTries} intento (con penalización de puntuación).`
            : `Not the sharpest move. ${remainingTries} try remaining (reduced credit on 2nd try).`,
        );
      } else {
        setFeedback(
          es
            ? 'Sin más intentos en esta posición. Revisa la jugada ganadora marcada en verde.'
            : 'Out of tries for this position. Review the winning move highlighted in green.',
        );
        finishCurrentPuzzle({
          solved: false,
          skipped: false,
          completedPlies: pliesCompleted,
          totalWrong: nextTotalWrong,
          showSolutionArrowUci: expected,
        });
      }
    }
  };

  const handleSkipPosition = () => {
    if (locked) return;
    const expected = currentPuzzle.solution[moveIdx];
    soundEngine.play('click');
    finishCurrentPuzzle({
      solved: false,
      skipped: true,
      completedPlies: pliesCompleted,
      totalWrong: wrongMovesTotal,
      showSolutionArrowUci: expected,
    });
  };

  const handleAdvanceAfterReveal = () => {
    if (!pendingNextRef.current) return;
    const { nextState, nextHistory } = pendingNextRef.current;
    pendingNextRef.current = null;
    soundEngine.play('click');
    proceedToNextOrFinish(nextState, nextHistory);
  };

  const completeOnboarding = () => {
    updateUser((prev) => ({ ...prev, onboarded: true }));
    addXp(
      usedQuickStart ? 25 : 75,
      es ? 'Calibración inicial completada' : 'Adaptive placement completed',
    );
  };

  const currentNumber = history.length + (reveal ? 0 : 1);
  const progressPercent = Math.min(
    100,
    Math.round((history.length / MIN_PLACEMENT_PUZZLES) * 100),
  );
  const isFineTuning =
    history.length >= MIN_PLACEMENT_PUZZLES &&
    history.length < MAX_PLACEMENT_PUZZLES;
  const triesRemaining = Math.max(0, MAX_TRIES_PER_MOVE - triesUsedOnMove);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-canvas)',
        padding: '24px 16px 48px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: stage === 'test' ? 960 : 780,
        }}
      >
        {/* Minimal Brand Header + Language Switcher */}
        <div className="eq-row-between" style={{ marginBottom: 22 }}>
          <div className="eq-row" style={{ gap: 10 }}>
            <img
              src={brandIcon}
              alt="ELOQUEST"
              style={{ width: 38, height: 38, borderRadius: 11 }}
            />
            <div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontSize: '1.1rem',
                }}
              >
                ELO<span style={{ color: 'var(--accent-coral)' }}>QUEST</span>
              </div>
              <div className="eq-display-kicker" style={{ fontSize: '0.62rem' }}>
                STOCKFISH 19 ACADEMY
              </div>
            </div>
          </div>

          <button
            type="button"
            className="eq-pill"
            onClick={() => setLocale(user.locale === 'en' ? 'es' : 'en')}
          >
            {user.locale === 'en' ? 'ESPAÑOL' : 'ENGLISH'}
          </button>
        </div>

        {/* STAGE 0: WELCOME + EXPERIENCE ANCHOR + STYLE */}
        {stage === 'welcome' && (
          <div className="eq-stack eq-animate-in">
            <div className="eq-card eq-card--forest" style={{ padding: 0 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  alignItems: 'center',
                }}
              >
                <div style={{ padding: '28px 26px' }} className="eq-stack-sm">
                  <span
                    className="eq-badge"
                    style={{
                      background: 'rgba(255,255,255,0.14)',
                      color: '#ffffff',
                      alignSelf: 'flex-start',
                    }}
                  >
                    <Sparkles size={13} />
                    {es
                      ? 'TEST ADAPTATIVO GLICKO-2 · 12–15 RETOS'
                      : 'GLICKO-2 ADAPTIVE PLACEMENT · 12–15 POSITIONS'}
                  </span>
                  <h1
                    style={{
                      fontSize: 'clamp(1.6rem, 3.3vw, 2.2rem)',
                      lineHeight: 1.08,
                      color: '#ffffff',
                    }}
                  >
                    {es
                      ? 'CALIBRA TU ELO REAL CON PRECISIÓN'
                      : 'CALIBRATE YOUR TRUE STARTING ELO'}
                  </h1>
                  <p
                    style={{
                      fontSize: '0.88rem',
                      color: 'var(--text-on-hero-muted)',
                    }}
                  >
                    {es
                      ? '12 a 15 posiciones adaptativas sin pistas gratis. La dificultad se ajusta en vivo según tus aciertos, errores y tiempo.'
                      : '12 to 15 adaptive blind positions with no spoilers. Difficulty adapts live to your accuracy, tries, and solve speed.'}
                  </p>
                </div>
                <img
                  src={heroPiecesImg}
                  alt="Sculpted obsidian chess pieces"
                  style={{
                    width: '100%',
                    height: '100%',
                    minHeight: 210,
                    maxHeight: 270,
                    objectFit: 'cover',
                  }}
                />
              </div>
            </div>

            <div className="eq-card eq-stack">
              <div>
                <label
                  htmlFor="onb-gamertag"
                  className="eq-display-kicker"
                  style={{ display: 'block', marginBottom: 8 }}
                >
                  {es ? 'Tu Nombre / Gamertag' : 'Your Name / Handle'}
                </label>
                <input
                  id="onb-gamertag"
                  type="text"
                  maxLength={20}
                  className="eq-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    es ? 'Ej: Ana, ShadowKnight…' : 'e.g. Anna Wilson, MagnusFan…'
                  }
                />
              </div>

              {/* Experience Level Self-Anchor */}
              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 10 }}>
                  {es
                    ? '¿Cuál describe mejor tu experiencia actual?'
                    : 'Which best describes your current chess experience?'}
                </div>
                <div className="eq-grid-2" style={{ gap: 10 }}>
                  {EXPERIENCE_OPTIONS.map((opt) => {
                    const active = experience === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setExperience(opt.id);
                          soundEngine.play('click');
                        }}
                        className="eq-card"
                        style={{
                          padding: 13,
                          textAlign: 'left',
                          borderColor: active
                            ? 'var(--eq-forest-700)'
                            : 'var(--border-subtle)',
                          background: active
                            ? 'rgba(30, 77, 59, 0.08)'
                            : 'var(--bg-surface)',
                        }}
                      >
                        <div className="eq-row-between" style={{ marginBottom: 2 }}>
                          <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                            {opt.label[user.locale]}
                          </span>
                          <span
                            className="eq-mono"
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: 'var(--text-muted)',
                            }}
                          >
                            ~{opt.quickStartGameElo}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {opt.description[user.locale]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Style preference */}
              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 10 }}>
                  {es
                    ? '¿Qué estilo te emociona más sobre el tablero?'
                    : 'Which chess style excites you most?'}
                </div>
                <div className="eq-grid-2" style={{ gap: 10 }}>
                  {METHODOLOGIES.map((m) => {
                    const active = vibe === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setVibe(m.id);
                          soundEngine.play('click');
                        }}
                        className="eq-card"
                        style={{
                          padding: 13,
                          textAlign: 'left',
                          borderColor: active
                            ? 'var(--accent-coral)'
                            : 'var(--border-subtle)',
                          background: active
                            ? 'var(--eq-coral-100)'
                            : 'var(--bg-surface)',
                          color: active ? '#1a2c24' : 'var(--text-primary)',
                        }}
                      >
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: '0.9rem',
                            marginBottom: 2,
                          }}
                        >
                          {m.name[user.locale]}
                        </div>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            color: active ? '#4a5a53' : 'var(--text-secondary)',
                          }}
                        >
                          {m.tagline[user.locale]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="eq-row"
                style={{ flexWrap: 'wrap', gap: 10, paddingTop: 4 }}
              >
                <button
                  id="onb-start-btn"
                  type="button"
                  className="eq-btn eq-btn--primary eq-btn--lg"
                  style={{ flex: 1 }}
                  onClick={startAdaptiveTest}
                >
                  {es
                    ? 'Iniciar Test Adaptativo (12–15)'
                    : 'Start Adaptive Placement (12–15)'}
                  <ArrowRight size={18} />
                </button>
                <button
                  id="onb-skip-btn"
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--lg"
                  onClick={handleQuickStart}
                >
                  {es
                    ? `Entrar Directo (~${selectedExperience.quickStartGameElo})`
                    : `Quick Start (~${selectedExperience.quickStartGameElo})`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STAGE 1: ADAPTIVE GLICKO-2 BOARD ASSESSMENT */}
        {stage === 'test' && (
          <div className="eq-stack eq-animate-in">
            <div>
              <div
                className="eq-row-between"
                style={{ marginBottom: 8, flexWrap: 'wrap', gap: 8 }}
              >
                <span className="eq-display-kicker">
                  {isFineTuning
                    ? es
                      ? `AJUSTE FINAL (${currentNumber}/${MAX_PLACEMENT_PUZZLES})`
                      : `FINE-TUNING CALIBRATION (${currentNumber}/${MAX_PLACEMENT_PUZZLES})`
                    : es
                      ? `POSICIÓN ${currentNumber} DE ${MIN_PLACEMENT_PUZZLES}–${MAX_PLACEMENT_PUZZLES}`
                      : `POSITION ${currentNumber} OF ${MIN_PLACEMENT_PUZZLES}–${MAX_PLACEMENT_PUZZLES}`}
                </span>
                <div className="eq-row" style={{ gap: 8 }}>
                  <span className="eq-badge eq-badge--forest">
                    {playerSide === 'w'
                      ? es
                        ? '⬜ Blancas mueven'
                        : '⬜ White to move'
                      : es
                        ? '⬛ Negras mueven'
                        : '⬛ Black to move'}
                  </span>
                  {!reveal && (
                    <span
                      className={`eq-badge ${
                        triesRemaining === 1 ? 'eq-badge--coral' : 'eq-badge--gold'
                      }`}
                    >
                      {es
                        ? `${triesRemaining} ${triesRemaining === 1 ? 'intento' : 'intentos'}`
                        : `${triesRemaining} ${triesRemaining === 1 ? 'try' : 'tries'} left`}
                    </span>
                  )}
                </div>
              </div>
              <div className="eq-progress-track">
                <div
                  className="eq-progress-fill"
                  style={{ width: `${Math.max(6, progressPercent)}%` }}
                />
              </div>
            </div>

            <div className="eq-grid-12">
              <div
                className="eq-col-7"
                style={{ maxWidth: 480, width: '100%', margin: '0 auto' }}
              >
                <ChessBoard
                  fen={fen}
                  orientation={playerSide}
                  allowedColor={playerSide}
                  interactive={!locked}
                  boardTheme={user.boardTheme}
                  lastMove={lastMove}
                  arrows={arrows}
                  badge={badge}
                  onMove={handleDiagMove}
                />
              </div>

              <div className="eq-col-5 eq-card eq-stack">
                <div>
                  <span
                    className="eq-display-kicker"
                    style={{ color: 'var(--accent-coral)' }}
                  >
                    {es ? 'EVALUACIÓN CIEGA · GLICKO-2' : 'BLIND ASSESSMENT · GLICKO-2'}
                  </span>
                  <h2 style={{ fontSize: '1.28rem', marginTop: 4 }}>
                    {reveal
                      ? reveal.title
                      : playerSide === 'w'
                        ? es
                          ? 'Encuentra la mejor jugada (Blancas)'
                          : 'Find the Best Move (White)'
                        : es
                          ? 'Encuentra la mejor jugada (Negras)'
                          : 'Find the Best Move (Black)'}
                  </h2>
                </div>

                {!reveal ? (
                  <>
                    <div
                      className="eq-card eq-card--subtle"
                      style={{
                        padding: 15,
                        fontSize: '0.88rem',
                        lineHeight: 1.55,
                      }}
                    >
                      {feedback}
                    </div>

                    <div
                      style={{
                        fontSize: '0.76rem',
                        color: 'var(--text-muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <ShieldAlert size={14} />
                      {es
                        ? 'Sin pistas en evaluación: acertar al 2.º intento otorga crédito reducido.'
                        : 'No hints during placement: 2nd-try solves receive reduced credit.'}
                    </div>

                    <div className="eq-row" style={{ gap: 10 }}>
                      <button
                        type="button"
                        className="eq-btn eq-btn--ghost"
                        style={{ width: '100%' }}
                        disabled={locked}
                        onClick={handleSkipPosition}
                      >
                        <HelpCircle size={15} />
                        {es ? 'No lo veo (Saltar)' : 'I don’t know (Skip)'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="eq-card eq-card--subtle"
                      style={{
                        padding: 15,
                        fontSize: '0.88rem',
                        lineHeight: 1.55,
                        borderLeft: `4px solid ${
                          reveal.outcome === 'clean'
                            ? '#2f855a'
                            : reveal.outcome === 'partial'
                              ? '#d97706'
                              : '#d64545'
                        }`,
                      }}
                    >
                      <div
                        style={{
                          fontWeight: 800,
                          marginBottom: 6,
                          color:
                            reveal.outcome === 'clean'
                              ? '#2f855a'
                              : reveal.outcome === 'partial'
                                ? '#b45309'
                                : '#c53030',
                        }}
                      >
                        {reveal.outcome === 'clean'
                          ? es
                            ? '✓ Resuelto al primer intento'
                            : '✓ Clean 1st-try solve'
                          : reveal.outcome === 'partial'
                            ? es
                              ? `◐ Crédito parcial (${Math.round(reveal.scoreAwarded * 100)}%)`
                              : `◐ Partial credit (${Math.round(reveal.scoreAwarded * 100)}%)`
                            : es
                              ? '✕ Posición fallada — solución marcada en verde'
                              : '✕ Missed — winning move shown in green'}
                      </div>
                      <div>{reveal.explanation}</div>
                    </div>

                    <button
                      id="onb-next-puzzle-btn"
                      type="button"
                      className="eq-btn eq-btn--primary"
                      onClick={handleAdvanceAfterReveal}
                    >
                      {history.length >= MAX_PLACEMENT_PUZZLES ||
                      (history.length >= MIN_PLACEMENT_PUZZLES &&
                        glickoState.rd <= 102)
                        ? es
                          ? 'Ver mi ELO Calibrado'
                          : 'See My Calibrated ELO'
                        : es
                          ? 'Siguiente Posición'
                          : 'Next Position'}
                      <ArrowRight size={17} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STAGE 2: PERSONALIZED PROFILE RESULT */}
        {stage === 'summary' && summary && (
          <div className="eq-card eq-stack eq-animate-pop" style={{ padding: 28 }}>
            <div style={{ textAlign: 'center' }} className="eq-stack-sm">
              <span
                className="eq-badge eq-badge--forest"
                style={{ alignSelf: 'center' }}
              >
                <CheckCircle2 size={14} />
                {usedQuickStart
                  ? es
                    ? 'PERFIL INICIAL LISTO'
                    : 'STARTING PROFILE READY'
                  : es
                    ? 'CALIBRACIÓN GLICKO-2 COMPLETADA'
                    : 'GLICKO-2 PLACEMENT COMPLETE'}
              </span>
              <h1 style={{ fontSize: '1.8rem' }}>
                {es
                  ? `¡Listo, ${user.name}! Este es tu perfil`
                  : `Welcome, ${user.name}! Your calibrated profile`}
              </h1>
            </div>

            <div className="eq-grid-2" style={{ gap: 14 }}>
              <div
                className="eq-card eq-card--subtle"
                style={{ textAlign: 'center' }}
              >
                <div className="eq-display-kicker">
                  {es ? 'ELO Inicial de Partida' : 'Estimated Game ELO'}
                </div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '2.2rem',
                    fontWeight: 800,
                    color: 'var(--eq-forest-700)',
                    margin: '6px 0 2px',
                  }}
                >
                  {summary.gameElo}
                  <span
                    style={{
                      fontSize: '0.95rem',
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      marginLeft: 6,
                    }}
                  >
                    ±{summary.gameRd}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  {getPlayerTier(summary.gameElo, user.locale)} ·{' '}
                  {es ? 'Provisional' : 'Provisional'}
                </div>
                {!usedQuickStart && (
                  <div
                    style={{
                      fontSize: '0.73rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {es
                      ? `Nivel táctico en puzzles: ${summary.puzzleRating} · Confianza ${summary.confidencePercent}%`
                      : `Tactical puzzle rating: ${summary.puzzleRating} · ${summary.confidencePercent}% confidence`}
                  </div>
                )}
              </div>

              <div
                className="eq-card eq-card--subtle"
                style={{ textAlign: 'center' }}
              >
                <div className="eq-display-kicker">
                  {es ? 'Tu Mejor Metodología' : 'Best Methodology Match'}
                </div>
                <div
                  style={{
                    fontSize: '1.15rem',
                    fontWeight: 800,
                    margin: '10px 0 6px',
                  }}
                >
                  {selectedMethod.name[user.locale]}
                </div>
                <span className="eq-badge eq-badge--coral">
                  {user.methodologyScores[selectedMethod.id]}% Match
                </span>
                <div
                  style={{
                    fontSize: '0.73rem',
                    color: 'var(--text-muted)',
                    marginTop: 8,
                  }}
                >
                  {es
                    ? 'Tus primeras 5 partidas vs Stockfish 19 afinarán tu ELO rápidamente.'
                    : 'Your first 5 games vs Stockfish 19 will fine-tune your ELO quickly.'}
                </div>
              </div>
            </div>

            {!usedQuickStart && (
              <div
                className="eq-card eq-card--subtle"
                style={{ padding: 16 }}
              >
                <div
                  className="eq-row-between"
                  style={{ flexWrap: 'wrap', gap: 10, marginBottom: 10 }}
                >
                  <span className="eq-display-kicker">
                    <Target size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                    {es ? 'RESUMEN DE LA PRUEBA' : 'ASSESSMENT BREAKDOWN'}
                  </span>
                  <span
                    className="eq-mono"
                    style={{
                      fontSize: '0.76rem',
                      color: 'var(--text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Clock size={13} />
                    {es
                      ? `Promedio ${summary.avgSolveTimeSec}s / posición`
                      : `Avg ${summary.avgSolveTimeSec}s / position`}
                  </span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 10,
                    textAlign: 'center',
                  }}
                >
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div
                      className="eq-mono"
                      style={{
                        fontSize: '1.2rem',
                        fontWeight: 800,
                        color: '#2f855a',
                      }}
                    >
                      {summary.cleanSolves}/{summary.totalPuzzles}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {es ? 'Al 1.º intento' : '1st-try clean'}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div
                      className="eq-mono"
                      style={{
                        fontSize: '1.2rem',
                        fontWeight: 800,
                        color: '#b45309',
                      }}
                    >
                      {summary.partialSolves}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {es ? 'Parciales / 2.º' : 'Partial / 2nd try'}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div
                      className="eq-mono"
                      style={{
                        fontSize: '1.2rem',
                        fontWeight: 800,
                        color: '#c53030',
                      }}
                    >
                      {summary.misses}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {es ? 'Falladas / Saltadas' : 'Missed / Skipped'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="eq-card eq-card--forest" style={{ padding: 22 }}>
              <div
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  opacity: 0.85,
                  marginBottom: 10,
                }}
              >
                {es
                  ? 'TU PLAN PERSONALIZADO (14 DÍAS)'
                  : 'YOUR 14-DAY TRAINING ROADMAP'}
              </div>
              <ul
                style={{
                  margin: '0 0 18px',
                  paddingLeft: 18,
                  fontSize: '0.88rem',
                  color: 'var(--text-on-hero-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <li>
                  {es
                    ? `Enfoque principal: ${selectedMethod.focus.es.join(', ')}.`
                    : `Core focus: ${selectedMethod.focus.en.join(', ')}.`}
                </li>
                <li>
                  {es
                    ? `Meta realista en 14 días: ${summary.gameElo + 120} ELO combinando partidas vs Stockfish 19 y drills SM-2.`
                    : `Realistic 14-day target: ${summary.gameElo + 120} ELO via Stockfish 19 coaching & SM-2 drills.`}
                </li>
                <li>
                  {es
                    ? 'Tu ELO de partida es conservador respecto al nivel de puzzles para reflejar partidas reales.'
                    : 'Your Game ELO is calibrated conservatively below puzzle strength to match real-game performance.'}
                </li>
              </ul>

              <button
                id="onb-enter-academy-btn"
                type="button"
                className="eq-btn eq-btn--hero-outline"
                onClick={completeOnboarding}
              >
                <span>
                  {es
                    ? `Entrar a mi Academia (+${usedQuickStart ? 25 : 75} XP)`
                    : `Enter My Academy (+${usedQuickStart ? 25 : 75} XP)`}
                </span>
                <ArrowRight size={19} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
