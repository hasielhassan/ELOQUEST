import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import brandIcon from '../assets/brand-icon.png';
import heroPiecesImg from '../assets/hero-pieces.webp';
import { ChessBoard } from '../components/ChessBoard';
import { LegalModal, type LegalTab } from '../components/LegalModal';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules } from '../core/chess/ChessRules';
import { t, tf } from '../core/i18n/translations';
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
import { HISTORICAL_BOTS } from '../data/bots/historicalBots';
import { DIAGNOSTIC_TESTS } from '../data/diagnostic';
import { METHODOLOGIES } from '../data/methodologies';
import { useApp } from '../state/AppContext';

type OnboardingStage = 'welcome' | 'test' | 'summary';

function pickClosestBotId(targetElo: number): string {
  let closest = HISTORICAL_BOTS[0];
  let bestDiff = Math.abs(closest.estimatedElo - targetElo);
  for (const bot of HISTORICAL_BOTS) {
    const diff = Math.abs(bot.estimatedElo - targetElo);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = bot;
    }
  }
  return closest.id;
}

interface RevealState {
  outcome: 'clean' | 'partial' | 'miss';
  title: string;
  explanation: string;
  scoreAwarded: number;
}

function isUnmodifiedLeftClick(e: React.MouseEvent<HTMLAnchorElement>): boolean {
  return !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);
}

export const OnboardingSurface: React.FC = () => {
  const {
    user,
    pwa,
    cloudConfig,
    cloudUser,
    updateUser,
    setLocale,
    addXp,
    navigate,
    startGoogleSignIn,
  } = useApp();

  const locale = user.locale;
  const es = locale === 'es';

  const isRetaking =
    user.gamesPlayed > 0 ||
    user.completedPuzzles.length > 0 ||
    user.completedNodes.length > 0 ||
    (user.completedLessonIds?.length ?? 0) > 0 ||
    user.xp > 50 ||
    user.eloHistory.length > 1;

  const [stage, setStage] = useState<OnboardingStage>('welcome');
  const [name, setName] = useState<string>(user.name === 'Player' ? '' : user.name);
  const [experience, setExperience] = useState<ExperienceLevel>('beginner');
  const [vibe, setVibe] = useState<MethodologyId>(user.preferredMethodology);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');

  // Adaptive CAT / Glicko-2 state
  const [glickoState, setGlickoState] = useState<Glicko2State>(() =>
    createInitialGlicko2State('beginner'),
  );
  const [history, setHistory] = useState<PlacementResponse[]>([]);
  const [currentPuzzle, setCurrentPuzzle] = useState<DiagnosticTest>(DIAGNOSTIC_TESTS[0]);
  const [puzzleStartMs, setPuzzleStartMs] = useState<number>(0);
  const [summary, setSummary] = useState<PlacementSummary | null>(null);
  const [usedInstantSetup, setUsedInstantSetup] = useState<boolean>(false);

  // Per-puzzle board state
  const [fen, setFen] = useState<string>(DIAGNOSTIC_TESTS[0].fen);
  const [moveIdx, setMoveIdx] = useState<number>(0);
  const [triesUsedOnMove, setTriesUsedOnMove] = useState<number>(0);
  const [wrongMovesTotal, setWrongMovesTotal] = useState<number>(0);
  const [pliesCompleted, setPliesCompleted] = useState<number>(0);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [feedback, setFeedback] = useState<string>('');
  const [locked, setLocked] = useState<boolean>(false);
  const [reveal, setReveal] = useState<RevealState | null>(null);

  // Keep latest next-step callback and clean up opponent-reply timers on exit/unmount
  const pendingNextRef = useRef<{
    nextState: Glicko2State;
    nextHistory: PlacementResponse[];
  } | null>(null);
  const replyTimerRef = useRef<number | null>(null);

  const clearReplyTimer = () => {
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearReplyTimer();
  }, []);

  const selectedMethod = useMemo(
    () => METHODOLOGIES.find((m) => m.id === vibe) ?? METHODOLOGIES[0],
    [vibe],
  );
  const selectedExperience = useMemo(() => getExperienceOption(experience), [experience]);

  const playerSide: PieceColor = useMemo(
    () => getFenTurn(currentPuzzle.fen),
    [currentPuzzle.fen],
  );

  const buildBlindPrompt = (side: PieceColor, plies: number): string => {
    const sideLabel =
      side === 'w'
        ? es
          ? 'Juegan las blancas'
          : 'White to move'
        : es
          ? 'Juegan las negras'
          : 'Black to move';
    if (es) {
      return `${sideLabel}. Encuentra la mejor jugada${plies > 1 ? ' (secuencia táctica)' : ''}. Tienes ${MAX_TRIES_PER_MOVE} intentos por jugada; acertar al primer intento otorga crédito completo.`;
    }
    return `${sideLabel}. Find the strongest move${plies > 1 ? ' (multi-move sequence)' : ''}. You have ${MAX_TRIES_PER_MOVE} tries per move; solving on the first try awards full credit.`;
  };

  const loadPuzzle = (puzzle: DiagnosticTest) => {
    clearReplyTimer();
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
    instantSetup: boolean,
  ) => {
    clearReplyTimer();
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
      puzzleRating: instantSetup ? undefined : finalSummary.puzzleRating,
      eloHistory: [finalSummary.gameElo],
      preferredMethodology: vibe,
      methodologyScores: scores,
      skills: finalSummary.skills,
      selectedBotId:
        prev.gamesPlayed === 0 ? pickClosestBotId(finalSummary.gameElo) : prev.selectedBotId,
    }));

    setSummary(finalSummary);
    setUsedInstantSetup(instantSetup);
    soundEngine.play('victory');
    setStage('summary');
  };

  const startAdaptiveTest = () => {
    const initial = createInitialGlicko2State(experience);
    const firstPuzzle =
      selectNextPlacementPuzzle(DIAGNOSTIC_TESTS, initial, []) ?? DIAGNOSTIC_TESTS[0];
    setGlickoState(initial);
    setHistory([]);
    setSummary(null);
    setUsedInstantSetup(false);
    loadPuzzle(firstPuzzle);
    soundEngine.play('success');
    setStage('test');
  };

  const handleInstantSetup = () => {
    clearReplyTimer();
    const opt = getExperienceOption(experience);
    const instantSummary: PlacementSummary = {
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
    commitProfileToStore(instantSummary, true);
  };

  const handleCancelAndReturnToProfile = () => {
    clearReplyTimer();
    updateUser((prev) => ({ ...prev, onboarded: true }));
    navigate('profile');
  };

  const handleBackToSetup = () => {
    clearReplyTimer();
    soundEngine.play('click');
    setStage('welcome');
  };

  const proceedToNextOrFinish = (
    nextState: Glicko2State,
    nextHistory: PlacementResponse[],
  ) => {
    const remaining = DIAGNOSTIC_TESTS.length - nextHistory.length;
    if (shouldStopPlacement(nextHistory.length, nextState.rd, remaining)) {
      const finalSummary = finalizePlacement(experience, nextState, nextHistory);
      commitProfileToStore(finalSummary, false);
      return;
    }

    const nextPuzzle = selectNextPlacementPuzzle(DIAGNOSTIC_TESTS, nextState, nextHistory);
    if (!nextPuzzle) {
      const finalSummary = finalizePlacement(experience, nextState, nextHistory);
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
    const solveTimeSec = Math.max(1, Math.round((Date.now() - puzzleStartMs) / 1000));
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
      title: currentPuzzle.title[locale],
      explanation: currentPuzzle.explanation[locale],
      scoreAwarded: evaluated.score,
    });

    pendingNextRef.current = { nextState, nextHistory };
  };

  const handleDiagMove = (from: string, to: string, promotion?: PromotionPiece) => {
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
            ? 'Buena jugada. El rival responde… completa la secuencia.'
            : 'Strong move. Opponent replies… finish the sequence.',
        );
        replyTimerRef.current = window.setTimeout(() => {
          replyTimerRef.current = null;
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
            ? `No es la mejor jugada. Te queda ${remainingTries} intento (con crédito reducido).`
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
      usedInstantSetup ? 25 : 75,
      es ? 'Calibración inicial completada' : 'Adaptive placement completed',
    );
  };

  const currentNumber = history.length + (reveal ? 0 : 1);
  const progressPercent = Math.min(
    100,
    Math.round((history.length / MIN_PLACEMENT_PUZZLES) * 100),
  );
  const isFineTuning =
    history.length >= MIN_PLACEMENT_PUZZLES && history.length < MAX_PLACEMENT_PUZZLES;
  const triesRemaining = Math.max(0, MAX_TRIES_PER_MOVE - triesUsedOnMove);

  const stepNumber = stage === 'welcome' ? 1 : stage === 'test' ? 2 : 3;
  const stepLabel = es ? `Paso ${stepNumber} de 3` : `Step ${stepNumber} of 3`;

  const privacyHref = es ? '/es/privacy' : '/privacy';
  const termsHref = es ? '/es/terms' : '/terms';

  const openLegal = (tab: LegalTab) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isUnmodifiedLeftClick(e)) return;
    e.preventDefault();
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const canSignInWithGoogle =
    !cloudUser && pwa.isOnline && cloudConfig?.googleAuthEnabled !== false;

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--bg-canvas)',
        padding:
          'calc(20px + env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) calc(36px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px))',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <a href="#eq-main-content" className="eq-skip-link">
        {t(locale, 'skipToContent')}
      </a>

      <div
        style={{
          width: '100%',
          maxWidth: stage === 'test' ? 960 : 780,
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          justifyContent: 'center',
        }}
      >
        {/* Minimal Brand Header + Step Indicator + Language Switcher */}
        <header style={{ marginBottom: 20 }}>
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div className="eq-row" style={{ gap: 10 }}>
              <img
                src={brandIcon}
                alt=""
                aria-hidden="true"
                width={38}
                height={38}
                style={{ width: 38, height: 38, borderRadius: 11 }}
              />
              <div>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontWeight: 700,
                    fontSize: '1.1rem',
                  }}
                >
                  ELO<span style={{ color: 'var(--text-coral)' }}>QUEST</span>
                </div>
                <div className="eq-display-kicker" style={{ fontSize: '0.62rem' }}>
                  {t(locale, 'brandSubtitle')}
                </div>
              </div>
            </div>

            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span
                className="eq-badge eq-badge--forest eq-mono"
                aria-label={stepLabel}
              >
                {stepLabel}
              </span>
              {isRetaking && (
                <button
                  type="button"
                  className="eq-pill"
                  onClick={handleCancelAndReturnToProfile}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  {es ? 'Volver al perfil' : 'Return to profile'}
                </button>
              )}
              <button
                type="button"
                className="eq-pill"
                aria-label={t(locale, 'switchLanguage')}
                onClick={() => setLocale(locale === 'en' ? 'es' : 'en')}
              >
                {locale === 'en' ? 'Español' : 'English'}
              </button>
            </div>
          </div>

          {/* 3-Step Visual Stepper Bar */}
          <div
            aria-hidden="true"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 6,
              marginTop: 12,
            }}
          >
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                style={{
                  height: 4,
                  borderRadius: 999,
                  background:
                    step <= stepNumber ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  transition: 'background-color var(--duration-fast) var(--ease-out)',
                }}
              />
            ))}
          </div>
        </header>

        <main id="eq-main-content" tabIndex={-1}>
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
                        color: 'var(--text-on-hero)',
                        alignSelf: 'flex-start',
                      }}
                    >
                      <Sparkles size={13} aria-hidden="true" />
                      {t(locale, 'onboardingBadge')}
                    </span>
                    <h1
                      style={{
                        fontSize: 'clamp(1.55rem, 3.2vw, 2.1rem)',
                        lineHeight: 1.12,
                        color: 'var(--text-on-hero)',
                      }}
                    >
                      {es
                        ? 'Calibra tu Elo real con precisión'
                        : 'Calibrate your true starting Elo'}
                    </h1>
                    <p
                      style={{
                        fontSize: '0.88rem',
                        color: 'var(--text-on-hero-muted)',
                      }}
                    >
                      {es
                        ? 'Resuelve entre 12 y 15 posiciones adaptativas sin pistas. La dificultad se ajusta en vivo según tu precisión y tiempo.'
                        : 'Solve 12 to 15 adaptive blind positions with no spoilers. Difficulty adjusts live to your accuracy, tries, and solve speed.'}
                    </p>
                  </div>
                  <img
                    src={heroPiecesImg}
                    width={1152}
                    height={864}
                    decoding="async"
                    fetchPriority="high"
                    className="eq-onboarding-hero-img"
                    alt={
                      es
                        ? 'Piezas de ajedrez de obsidiana sobre un tablero'
                        : 'Sculpted obsidian chess pieces on a chessboard'
                    }
                  />
                </div>
              </div>

              <div className="eq-card eq-stack">
                {!cloudUser && (
                  <div
                    className="eq-card eq-card--subtle eq-row-between"
                    style={{ padding: '10px 14px', flexWrap: 'wrap', gap: 10 }}
                  >
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      {es ? '¿Ya tienes cuenta en la nube?' : 'Returning player?'}
                    </span>
                    <button
                      type="button"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      disabled={!canSignInWithGoogle}
                      onClick={startGoogleSignIn}
                    >
                      <ShieldCheck size={14} aria-hidden="true" />
                      {t(locale, 'profileCloudSignIn')}
                    </button>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="onb-gamertag"
                    className="eq-display-kicker"
                    style={{ display: 'block', marginBottom: 8 }}
                  >
                    {t(locale, 'onboardingNameLabel')}
                  </label>
                  <input
                    id="onb-gamertag"
                    type="text"
                    maxLength={20}
                    className="eq-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t(locale, 'onboardingNamePlaceholder')}
                  />
                </div>

                {/* Experience Level Self-Anchor */}
                <div>
                  <div
                    id="onb-exp-label"
                    className="eq-display-kicker"
                    style={{ marginBottom: 10 }}
                  >
                    {es
                      ? '¿Qué describe mejor tu experiencia actual?'
                      : 'Which best describes your current chess experience?'}
                  </div>
                  <div
                    role="radiogroup"
                    aria-labelledby="onb-exp-label"
                    className="eq-grid-2"
                    style={{ gap: 10 }}
                  >
                    {EXPERIENCE_OPTIONS.map((opt) => {
                      const active = experience === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setExperience(opt.id);
                            soundEngine.play('click');
                          }}
                          className="eq-card"
                          style={{
                            padding: 13,
                            textAlign: 'left',
                            borderColor: active
                              ? 'var(--accent-primary)'
                              : 'var(--border-subtle)',
                            background: active
                              ? 'var(--bg-forest-subtle)'
                              : 'var(--bg-surface)',
                          }}
                        >
                          <div className="eq-row-between" style={{ marginBottom: 2 }}>
                            <span
                              style={{
                                fontWeight: 700,
                                fontSize: '0.9rem',
                                color: active ? 'var(--text-accent)' : 'var(--text-primary)',
                              }}
                            >
                              {opt.label[locale]}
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
                            {opt.description[locale]}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Style preference */}
                <div>
                  <div
                    id="onb-style-label"
                    className="eq-display-kicker"
                    style={{ marginBottom: 10 }}
                  >
                    {es
                      ? '¿Qué estilo te atrae más sobre el tablero?'
                      : 'Which chess style fits your goal best?'}
                  </div>
                  <div
                    role="radiogroup"
                    aria-labelledby="onb-style-label"
                    className="eq-grid-2"
                    style={{ gap: 10 }}
                  >
                    {METHODOLOGIES.map((m) => {
                      const active = vibe === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setVibe(m.id);
                            soundEngine.play('click');
                          }}
                          className="eq-card"
                          style={{
                            padding: 13,
                            textAlign: 'left',
                            borderColor: active
                              ? 'var(--accent-primary)'
                              : 'var(--border-subtle)',
                            background: active
                              ? 'var(--bg-forest-subtle)'
                              : 'var(--bg-surface)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '0.9rem',
                              marginBottom: 2,
                              color: active ? 'var(--text-accent)' : 'var(--text-primary)',
                            }}
                          >
                            {m.name[locale]}
                          </div>
                          <div
                            style={{
                              fontSize: '0.76rem',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {m.tagline[locale]}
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
                    style={{ flex: '1 1 240px' }}
                    onClick={startAdaptiveTest}
                  >
                    {t(locale, 'onboardingStartPlacement')} (12–15)
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                  <button
                    id="onb-skip-btn"
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--lg"
                    style={{ flex: '0 1 auto' }}
                    onClick={handleInstantSetup}
                  >
                    {es
                      ? `Inicio inmediato (~${selectedExperience.quickStartGameElo})`
                      : `Instant setup (~${selectedExperience.quickStartGameElo})`}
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
                  <div>
                    <h1 style={{ fontSize: '1.3rem', fontWeight: 700 }}>
                      {t(locale, 'onboardingPlacementTitle')}
                    </h1>
                    <span className="eq-display-kicker">
                      {isFineTuning
                        ? es
                          ? `Ajuste final (${currentNumber}/${MAX_PLACEMENT_PUZZLES})`
                          : `Fine-tuning calibration (${currentNumber}/${MAX_PLACEMENT_PUZZLES})`
                        : tf(locale, 'onboardingPlacementProgress', {
                            current: currentNumber,
                            total: `${MIN_PLACEMENT_PUZZLES}–${MAX_PLACEMENT_PUZZLES}`,
                          })}
                    </span>
                  </div>
                  <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className="eq-badge eq-badge--forest">
                      {playerSide === 'w'
                        ? `${t(locale, 'white')} ${es ? 'mueven' : 'to move'}`
                        : `${t(locale, 'black')} ${es ? 'mueven' : 'to move'}`}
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
                <div className="eq-col-7 eq-board-stage" style={{ maxWidth: 480 }}>
                  <ChessBoard
                    fen={fen}
                    orientation={playerSide}
                    allowedColor={playerSide}
                    interactive={!locked}
                    boardTheme={user.boardTheme}
                    showCoordinates={user.showCoordinates}
                    locale={locale}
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
                      style={{ color: 'var(--text-coral)' }}
                    >
                      {es ? 'Evaluación adaptativa · Glicko-2' : 'Blind assessment · Glicko-2'}
                    </span>
                    <h2 style={{ fontSize: '1.22rem', marginTop: 4 }}>
                      {reveal
                        ? reveal.title
                        : playerSide === 'w'
                          ? es
                            ? 'Encuentra la mejor jugada (Blancas)'
                            : 'Find the best move (White)'
                          : es
                            ? 'Encuentra la mejor jugada (Negras)'
                            : 'Find the best move (Black)'}
                    </h2>
                  </div>

                  <div aria-live="polite" aria-atomic="true" className="eq-stack-sm">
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
                          <ShieldAlert size={14} aria-hidden="true" />
                          {es
                            ? 'Sin pistas durante la prueba: acertar al 2.º intento otorga crédito reducido.'
                            : 'No hints during placement: 2nd-try solves receive reduced credit.'}
                        </div>

                        <button
                          type="button"
                          className="eq-btn eq-btn--ghost eq-btn--full"
                          disabled={locked}
                          onClick={handleSkipPosition}
                        >
                          <HelpCircle size={15} aria-hidden="true" />
                          {es ? 'No lo veo (Saltar)' : 'I do not see it (Skip)'}
                        </button>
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
                                ? 'var(--eq-best)'
                                : reveal.outcome === 'partial'
                                  ? 'var(--eq-inaccuracy)'
                                  : 'var(--eq-blunder)'
                            }`,
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 700,
                              marginBottom: 6,
                              color:
                                reveal.outcome === 'clean'
                                  ? 'var(--text-accent)'
                                  : reveal.outcome === 'partial'
                                    ? 'var(--text-warning)'
                                    : 'var(--text-danger)',
                            }}
                          >
                            {reveal.outcome === 'clean'
                              ? es
                                ? `${t(locale, 'onboardingSolved')} al primer intento`
                                : `${t(locale, 'onboardingSolved')} on 1st try`
                              : reveal.outcome === 'partial'
                                ? es
                                  ? `Crédito parcial (${Math.round(reveal.scoreAwarded * 100)}%)`
                                  : `Partial credit (${Math.round(reveal.scoreAwarded * 100)}%)`
                                : es
                                  ? `${t(locale, 'onboardingMissed')}. Solución marcada en verde.`
                                  : `${t(locale, 'onboardingMissed')}. Winning move shown in green.`}
                          </div>
                          <div>{reveal.explanation}</div>
                        </div>

                        <button
                          id="onb-next-puzzle-btn"
                          type="button"
                          className="eq-btn eq-btn--primary eq-btn--full"
                          onClick={handleAdvanceAfterReveal}
                        >
                          {history.length >= MAX_PLACEMENT_PUZZLES ||
                          (history.length >= MIN_PLACEMENT_PUZZLES && glickoState.rd <= 102)
                            ? t(locale, 'onboardingFinish')
                            : t(locale, 'onboardingNextPuzzle')}
                          <ArrowRight size={17} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Persistent Exit Controls so no player is ever trapped in the CAT test */}
                  <div
                    className="eq-row"
                    style={{
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <button
                      type="button"
                      className="eq-btn eq-btn--outline eq-btn--sm"
                      style={{ flex: '1 1 140px' }}
                      onClick={handleInstantSetup}
                    >
                      {es ? 'Cambiar a inicio inmediato' : 'Switch to instant setup'}
                    </button>
                    {isRetaking ? (
                      <button
                        type="button"
                        className="eq-btn eq-btn--ghost eq-btn--sm"
                        onClick={handleCancelAndReturnToProfile}
                      >
                        {es ? 'Cancelar y volver al perfil' : 'Cancel & return to profile'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="eq-btn eq-btn--ghost eq-btn--sm"
                        onClick={handleBackToSetup}
                      >
                        {t(locale, 'cancel')}
                      </button>
                    )}
                  </div>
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
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {usedInstantSetup
                    ? es
                      ? 'Perfil inicial listo'
                      : 'Starting profile ready'
                    : es
                      ? 'Calibración Glicko-2 completada'
                      : 'Glicko-2 placement complete'}
                </span>
                <h1 style={{ fontSize: '1.75rem' }}>
                  {es
                    ? `${t(locale, 'onboardingResultTitle')}, ${user.name}`
                    : `${t(locale, 'onboardingResultTitle')}, ${user.name}`}
                </h1>
              </div>

              <div className="eq-grid-2" style={{ gap: 14 }}>
                <div className="eq-card eq-card--subtle" style={{ textAlign: 'center' }}>
                  <div className="eq-display-kicker">{t(locale, 'onboardingResultElo')}</div>
                  <div
                    className="eq-mono"
                    style={{
                      fontSize: '2.2rem',
                      fontWeight: 700,
                      color: 'var(--text-accent)',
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
                    {getPlayerTier(summary.gameElo, locale)} · Provisional
                  </div>
                  {!usedInstantSetup && (
                    <div
                      style={{
                        fontSize: '0.73rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {es
                        ? `Nivel táctico en ejercicios: ${summary.puzzleRating} · Confianza ${summary.confidencePercent}%`
                        : `Tactical puzzle rating: ${summary.puzzleRating} · ${summary.confidencePercent}% confidence`}
                    </div>
                  )}
                </div>

                <div className="eq-card eq-card--subtle" style={{ textAlign: 'center' }}>
                  <div className="eq-display-kicker">
                    {es ? 'Metodología recomendada' : 'Recommended methodology'}
                  </div>
                  <div
                    style={{
                      fontSize: '1.15rem',
                      fontWeight: 700,
                      margin: '10px 0 6px',
                    }}
                  >
                    {selectedMethod.name[locale]}
                  </div>
                  <span className="eq-badge eq-badge--coral">
                    {tf(locale, 'onboardingMatchPercent', {
                      pct: user.methodologyScores[selectedMethod.id],
                    })}
                  </span>
                  <div
                    style={{
                      fontSize: '0.73rem',
                      color: 'var(--text-muted)',
                      marginTop: 8,
                    }}
                  >
                    {es
                      ? 'Tus primeras 5 partidas contra Stockfish 19 afinarán tu Elo.'
                      : 'Your first 5 games against Stockfish 19 will refine your Elo.'}
                  </div>
                </div>
              </div>

              {!usedInstantSetup && (
                <div className="eq-card eq-card--subtle" style={{ padding: 16 }}>
                  <div
                    className="eq-row-between"
                    style={{ flexWrap: 'wrap', gap: 10, marginBottom: 10 }}
                  >
                    <span className="eq-display-kicker">
                      <Target
                        size={13}
                        aria-hidden="true"
                        style={{ verticalAlign: 'middle', marginRight: 5 }}
                      />
                      {es ? 'Resumen de la prueba' : 'Assessment breakdown'}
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
                      <Clock size={13} aria-hidden="true" />
                      {es
                        ? `Promedio ${summary.avgSolveTimeSec}s / posición`
                        : `Avg ${summary.avgSolveTimeSec}s / position`}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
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
                          fontWeight: 700,
                          color: 'var(--text-accent)',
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
                          fontWeight: 700,
                          color: 'var(--text-warning)',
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
                          fontWeight: 700,
                          color: 'var(--text-danger)',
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
                    opacity: 0.9,
                    marginBottom: 10,
                  }}
                >
                  {es ? 'Tu plan de entrenamiento de 14 días' : 'Your 14-day training roadmap'}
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
                      ? `Meta realista en 14 días: ${summary.gameElo + 120} Elo combinando partidas contra Stockfish 19 y repasos SM-2.`
                      : `Realistic 14-day target: ${summary.gameElo + 120} Elo via Stockfish 19 coaching and SM-2 drills.`}
                  </li>
                  <li>
                    {es
                      ? 'Tu Elo de partida es conservador respecto al nivel táctico para reflejar partidas reales.'
                      : 'Your game Elo is calibrated conservatively below puzzle strength to match real-game performance.'}
                  </li>
                </ul>

                <button
                  id="onb-enter-academy-btn"
                  type="button"
                  className="eq-btn eq-btn--hero-outline"
                  onClick={completeOnboarding}
                >
                  <span>
                    {t(locale, 'onboardingEnterAcademy')} (+{usedInstantSetup ? 25 : 75} XP)
                  </span>
                  <ArrowRight size={19} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Semantic Legal Footer */}
      <footer
        className="eq-row"
        style={{
          marginTop: 20,
          gap: 8,
          justifyContent: 'center',
          flexWrap: 'wrap',
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
        }}
      >
        <a
          href={privacyHref}
          onClick={openLegal('privacy')}
          className="eq-footer-link"
        >
          {t(locale, 'profilePrivacyPolicy')}
        </a>
        <span aria-hidden="true">·</span>
        <a
          href={termsHref}
          onClick={openLegal('terms')}
          className="eq-footer-link"
        >
          {t(locale, 'profileTermsOfService')}
        </a>
      </footer>

      <LegalModal
        open={legalOpen}
        initialTab={legalTab}
        locale={locale}
        onClose={() => setLegalOpen(false)}
      />
    </div>
  );
};
