import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Compass,
  Lightbulb,
  Repeat,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { InteractiveLessonRunner } from '../components/InteractiveLessonRunner';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules } from '../core/chess/ChessRules';
import { t, tf } from '../core/i18n/translations';
import type {
  BoardArrow,
  MethodologyId,
  PieceColor,
  PromotionPiece,
  Puzzle,
  SquareBadge,
} from '../core/storage/types';
import { narrateWrongDrillMove } from '../core/training/CoachAdvisor';
import type { LessonCapstoneIntent } from '../core/training/LessonEngine';
import { getDueCardIds, getMasteryPercent } from '../core/training/SrsScheduler';
import academyBookImg from '../assets/academy-book.webp';
import { Modal } from '../design-system/components/Modal';
import { INTERACTIVE_LESSONS } from '../data/interactiveLessons';
import { METHODOLOGIES } from '../data/methodologies';
import { PUZZLE_BANK } from '../data/puzzles';
import { ROADMAP_NODES } from '../data/roadmap';
import { useApp } from '../state/AppContext';

interface ActiveSession {
  id: string;
  title: string;
  xpReward: number;
  isRoadmapNode: boolean;
  puzzles: Puzzle[];
}

export const LearnSurface: React.FC = () => {
  const {
    user,
    learnIntent,
    clearLearnIntent,
    openArenaWithIntent,
    ensureEngineReady,
    setMethodology,
    recordPuzzleResult,
    updatePuzzleRating,
    markLessonCompleted,
    updateUser,
    addXp,
  } = useApp();

  const es = user.locale === 'es';
  const [tab, setTab] = useState<'courses' | 'lessons' | 'drills' | 'srs'>('courses');
  const [drillFilter, setDrillFilter] = useState<'all' | MethodologyId>('all');
  const [carouselIdx, setCarouselIdx] = useState<number>(0);

  // Active Interactive Lesson / Drill Player state
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [puzzleIdx, setPuzzleIdx] = useState<number>(0);
  const [moveStep, setMoveStep] = useState<number>(0);
  const [fen, setFen] = useState<string>(PUZZLE_BANK[0].fen);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [coachText, setCoachText] = useState<string>('');
  const [puzzleSolved, setPuzzleSolved] = useState<boolean>(false);
  const [locked, setLocked] = useState<boolean>(false);
  const [puzzleMistakes, setPuzzleMistakes] = useState<number>(0);
  const [totalMistakes, setTotalMistakes] = useState<number>(0);
  const [puzzleRated, setPuzzleRated] = useState<boolean>(false);
  const [lastRatingDelta, setLastRatingDelta] = useState<number | null>(null);
  const [sessionRatingDelta, setSessionRatingDelta] = useState<number>(0);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState<boolean>(false);
  const [completionModal, setCompletionModal] = useState<{
    title: string;
    xp: number;
    mistakes: number;
    puzzleRating: number;
    ratingDelta: number;
  } | null>(null);

  const allPuzzleIds = useMemo(() => PUZZLE_BANK.map((p) => p.id), []);
  const dueIds = useMemo(
    () => getDueCardIds(user.srsCards, allPuzzleIds),
    [user.srsCards, allPuzzleIds],
  );
  const masteryPct = useMemo(
    () => getMasteryPercent(user.srsCards, allPuzzleIds),
    [user.srsCards, allPuzzleIds],
  );

  const loadPuzzleInSession = (p: Puzzle) => {
    setFen(p.fen);
    setMoveStep(0);
    setLastMove(null);
    setArrows([]);
    setBadge(null);
    setCoachText(p.coachIntro[user.locale]);
    setPuzzleSolved(false);
    setLocked(false);
    setPuzzleMistakes(0);
    setPuzzleRated(false);
    setLastRatingDelta(null);
  };

  const startSession = (next: ActiveSession) => {
    if (next.puzzles.length === 0) return;
    void ensureEngineReady();
    soundEngine.play('success');
    setConfirmLeaveOpen(false);
    setSession(next);
    setPuzzleIdx(0);
    setTotalMistakes(0);
    setSessionRatingDelta(0);
    loadPuzzleInSession(next.puzzles[0]);
  };

  const startRoadmapNode = (nodeId: string) => {
    const node = ROADMAP_NODES.find((n) => n.id === nodeId);
    if (!node) return;
    const list = node.puzzleIds
      .map((id) => PUZZLE_BANK.find((p) => p.id === id))
      .filter((x): x is Puzzle => Boolean(x));
    startSession({
      id: node.id,
      title: node.title[user.locale],
      xpReward: node.xp,
      isRoadmapNode: true,
      puzzles: list,
    });
  };

  const startSinglePuzzle = (puzzleId: string) => {
    const p = PUZZLE_BANK.find((x) => x.id === puzzleId);
    if (!p) return;
    startSession({
      id: `drill_${p.id}`,
      title: p.title[user.locale],
      xpReward: 45,
      isRoadmapNode: false,
      puzzles: [p],
    });
  };

  const startSrsSession = () => {
    const ids = dueIds.length > 0 ? dueIds : allPuzzleIds.slice(0, 4);
    const list = ids
      .map((id) => PUZZLE_BANK.find((p) => p.id === id))
      .filter((x): x is Puzzle => Boolean(x));
    startSession({
      id: 'srs_review',
      title: es ? 'Sesión de repetición espaciada' : 'SM-2 spaced repetition',
      xpReward: list.length * 25,
      isRoadmapNode: false,
      puzzles: list,
    });
  };

  // Handle cross-surface launch intents (e.g., clicking a roadmap node from Home)
  useEffect(() => {
    if (!learnIntent) return;
    if (learnIntent.nodeId) {
      startRoadmapNode(learnIntent.nodeId);
    } else if (learnIntent.puzzleId) {
      startSinglePuzzle(learnIntent.puzzleId);
    } else if (learnIntent.srsOnly) {
      startSrsSession();
    }
    clearLearnIntent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [learnIntent]);

  // =================== INTERACTIVE LESSON PLAYER ===================
  if (session) {
    const currentPuzzle = session.puzzles[puzzleIdx];
    const startRules = new ChessRules(currentPuzzle.fen);
    const playerColor: PieceColor = startRules.turn();
    const progressPct = Math.round(((puzzleIdx + 1) / session.puzzles.length) * 100);
    const hasStartedMoves =
      puzzleIdx > 0 || moveStep > 0 || puzzleMistakes > 0 || totalMistakes > 0;

    const handleBackClick = () => {
      if (hasStartedMoves) {
        setConfirmLeaveOpen(true);
      } else {
        setSession(null);
      }
    };

    const handleMove = (from: string, to: string, promotion?: PromotionPiece) => {
      if (locked || puzzleSolved) return;
      const uci = `${from}${to}${promotion || ''}`;
      const expected = currentPuzzle.moves[moveStep];
      if (!expected) return;

      const probeRules = new ChessRules(fen);
      const playedInfo = probeRules.makeMove(from, to, promotion);
      const isExactExpected =
        expected.length === 5
          ? uci === expected
          : uci === expected || uci.slice(0, 4) === expected;
      const isImmediateMate = Boolean(
        playedInfo && probeRules.getStatus().type === 'checkmate',
      );

      if (isExactExpected || isImmediateMate) {
        const rules = new ChessRules(fen);
        if (isExactExpected) {
          rules.makeUciMove(expected);
        } else {
          rules.makeMove(from, to, promotion);
        }
        setFen(rules.fen());
        setLastMove({ from, to });
        setArrows([]);

        const isSacrifice =
          currentPuzzle.theme.en.includes('Sacrifice') && moveStep === 0;
        setBadge({
          square: to,
          symbol: isSacrifice ? '!!' : '!',
          color: isSacrifice ? '#0ea5a4' : '#2f855a',
        });
        soundEngine.play(isSacrifice ? 'brilliant' : 'success');

        const nextStep = moveStep + 1;
        setMoveStep(nextStep);

        if (!isImmediateMate && nextStep < currentPuzzle.moves.length) {
          setLocked(true);
          setCoachText(
            es
              ? `${isSacrifice ? '!! ¡Brillante!' : '! ¡Excelente!'} Observa la respuesta y completa la táctica…`
              : `${isSacrifice ? '!! Brilliant!' : '! Great move!'} Watch the reply and finish the tactic…`,
          );
          setTimeout(() => {
            const reply = currentPuzzle.moves[nextStep];
            rules.makeUciMove(reply);
            setFen(rules.fen());
            setLastMove({ from: reply.slice(0, 2), to: reply.slice(2, 4) });
            setBadge(null);
            setMoveStep(nextStep + 1);
            setLocked(false);
            soundEngine.play('capture');
          }, 480);
        } else {
          setPuzzleSolved(true);
          recordPuzzleResult(currentPuzzle.id, puzzleMistakes);
          if (!puzzleRated) {
            const res = updatePuzzleRating(currentPuzzle.elo, 120, true);
            setPuzzleRated(true);
            setLastRatingDelta(res.delta);
            setSessionRatingDelta((prev) => prev + res.delta);
          }
          setCoachText(
            isImmediateMate && !isExactExpected
              ? t(user.locale, 'puzzleMateAccepted')
              : currentPuzzle.coachSuccess[user.locale],
          );
        }
      } else {
        setPuzzleMistakes((m) => m + 1);
        setTotalMistakes((m) => m + 1);
        if (!puzzleRated) {
          const res = updatePuzzleRating(currentPuzzle.elo, 120, false);
          setPuzzleRated(true);
          setLastRatingDelta(res.delta);
          setSessionRatingDelta((prev) => prev + res.delta);
        }
        soundEngine.play('error');
        setBadge({ square: to, symbol: '?', color: '#d64545' });
        const expectedSan = new ChessRules(fen).uciLineToSan([expected], 1)[0];
        setCoachText(
          narrateWrongDrillMove(
            {
              fenBefore: fen,
              fenAfter: playedInfo ? probeRules.fen() : undefined,
              playedUci: uci,
              playedSan: playedInfo?.san ?? uci,
              expectedUci: expected,
              expectedSan,
              motifHint: currentPuzzle.theme[user.locale],
              revealSolution: false,
            },
            user.locale,
          ),
        );
      }
    };

    const handleNext = () => {
      if (puzzleIdx < session.puzzles.length - 1) {
        const nextIdx = puzzleIdx + 1;
        setPuzzleIdx(nextIdx);
        loadPuzzleInSession(session.puzzles[nextIdx]);
      } else {
        if (session.isRoadmapNode) {
          updateUser((prev) => ({
            ...prev,
            completedNodes: prev.completedNodes.includes(session.id)
              ? prev.completedNodes
              : [...prev.completedNodes, session.id],
            dailyMissions: { ...prev.dailyMissions, lessonDone: true },
          }));
        }
        addXp(session.xpReward, session.title);
        soundEngine.play('victory');
        setCompletionModal({
          title: session.title,
          xp: session.xpReward,
          mistakes: totalMistakes,
          puzzleRating: user.puzzleRating ?? user.elo,
          ratingDelta: sessionRatingDelta,
        });
        setConfirmLeaveOpen(false);
        setSession(null);
      }
    };

    return (
      <div className="eq-stack eq-animate-in">
        <div className="eq-row-between" style={{ gap: 14 }}>
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={handleBackClick}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            {es ? 'Volver' : 'Back'}
          </button>

          <div style={{ flex: 1, maxWidth: 400 }}>
            <div className="eq-progress-track">
              <div className="eq-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <span className="eq-badge eq-badge--forest eq-mono">
            {puzzleIdx + 1} / {session.puzzles.length}
          </span>
        </div>

        <div className="eq-grid-12">
          <div className="eq-col-7" style={{ maxWidth: 500, width: '100%', margin: '0 auto' }}>
            <ChessBoard
              fen={fen}
              orientation={playerColor}
              allowedColor={playerColor}
              interactive={!locked && !puzzleSolved}
              boardTheme={user.boardTheme}
              showCoordinates={user.showCoordinates}
              lastMove={lastMove}
              arrows={arrows}
              badge={badge}
              locale={user.locale}
              onMove={handleMove}
            />
          </div>

          <div className="eq-col-5 eq-card eq-stack">
            <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="eq-badge eq-badge--coral">
                {currentPuzzle.theme[user.locale]} · Elo {currentPuzzle.elo}
              </span>
              <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span
                  className="eq-badge eq-badge--forest eq-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  aria-live="polite"
                >
                  {t(user.locale, 'puzzleRatingLabel')}: {user.puzzleRating ?? user.elo}
                  {lastRatingDelta !== null && (
                    <span
                      style={{
                        color:
                          lastRatingDelta >= 0 ? 'var(--text-accent)' : 'var(--text-danger)',
                        marginLeft: 4,
                      }}
                    >
                      {lastRatingDelta >= 0 ? `+${lastRatingDelta}` : lastRatingDelta}
                    </span>
                  )}
                </span>
                <span className="eq-mono" style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-gold)' }}>
                  +{session.xpReward} XP
                </span>
              </div>
            </div>

            <div>
              <div className="eq-display-kicker">
                {playerColor === 'w'
                  ? es
                    ? 'Juegan blancas'
                    : 'White to move'
                  : es
                    ? 'Juegan negras'
                    : 'Black to move'}
              </div>
              <h1 style={{ fontSize: '1.35rem', marginTop: 4 }}>
                {currentPuzzle.title[user.locale]}
              </h1>
            </div>

            <div
              className="eq-card eq-card--subtle"
              style={{ padding: 16, fontSize: '0.9rem', lineHeight: 1.55 }}
              aria-live="polite"
              aria-atomic="true"
            >
              <div className="eq-display-kicker" style={{ color: 'var(--text-accent)', marginBottom: 6 }}>
                COACH NOVA
              </div>
              {coachText}
            </div>

            {!puzzleSolved ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => {
                    soundEngine.play('click');
                    setCoachText(currentPuzzle.hint[user.locale]);
                  }}
                >
                  <Lightbulb size={15} aria-hidden="true" />
                  {t(user.locale, 'learnHint')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => {
                    soundEngine.play('click');
                    const uci = currentPuzzle.moves[moveStep];
                    if (uci) {
                      setArrows([
                        { from: uci.slice(0, 2), to: uci.slice(2, 4), color: '#2f855a' },
                      ]);
                    }
                  }}
                >
                  <Target size={15} aria-hidden="true" />
                  {es ? 'Mostrar jugada' : 'Show move'}
                </button>
              </div>
            ) : (
              <button
                id="lesson-next-btn"
                type="button"
                className="eq-btn eq-btn--primary eq-btn--lg eq-btn--full"
                onClick={handleNext}
              >
                {puzzleIdx === session.puzzles.length - 1
                  ? es
                    ? `Completar (+${session.xpReward} XP)`
                    : `Finish session (+${session.xpReward} XP)`
                  : t(user.locale, 'learnNextDrill')}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => loadPuzzleInSession(currentPuzzle)}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {t(user.locale, 'learnRetryPuzzle')}
            </button>
          </div>
        </div>

        {/* Mid-lesson Exit Confirmation Modal */}
        <Modal
          open={confirmLeaveOpen}
          onClose={() => setConfirmLeaveOpen(false)}
          title={es ? '¿Salir de la lección actual?' : 'Leave current lesson?'}
          closeLabel={t(user.locale, 'modalClose')}
        >
          <div className="eq-stack">
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              {es
                ? 'Ya empezaste esta sesión. Si sales ahora perderás el progreso de la lección en curso.'
                : 'You already started this drill session. Leaving now will discard your current lesson progress.'}
            </p>
            <div className="eq-row" style={{ gap: 10 }}>
              <button
                type="button"
                className="eq-btn eq-btn--outline"
                style={{ flex: 1 }}
                onClick={() => setConfirmLeaveOpen(false)}
              >
                {t(user.locale, 'cancel')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--danger"
                style={{ flex: 1 }}
                onClick={() => {
                  setConfirmLeaveOpen(false);
                  setSession(null);
                }}
              >
                {es ? 'Salir de la lección' : 'Leave lesson'}
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // =================== EDITORIAL ACADEMY HUB ===================
  const sortedMethods = [...METHODOLOGIES].sort(
    (a, b) => (user.methodologyScores[b.id] || 0) - (user.methodologyScores[a.id] || 0),
  );
  const featuredNode = ROADMAP_NODES[carouselIdx % ROADMAP_NODES.length];
  const filteredDrills =
    drillFilter === 'all'
      ? PUZZLE_BANK
      : PUZZLE_BANK.filter((p) => p.methodology === drillFilter);

  return (
    <div className="eq-stack-lg eq-animate-in">
      {/* Editorial Title & Segmented Pills */}
      <div>
        <div className="eq-display-kicker" style={{ marginBottom: 4 }}>
          {t(user.locale, 'learnTitle')}
        </div>
        <h1 className="eq-display-hero" style={{ textTransform: 'none' }}>
          {t(user.locale, 'levelUpYourGame')}
        </h1>

        <div
          className="eq-scroll-pills"
          style={{ marginTop: 16 }}
          role="tablist"
          aria-label={t(user.locale, 'learnTitle')}
        >
          <button
            id="learn-tab-courses"
            type="button"
            role="tab"
            aria-selected={tab === 'courses'}
            aria-controls="learn-panel-courses"
            className={`eq-pill ${tab === 'courses' ? 'eq-pill--active' : ''}`}
            onClick={() => setTab('courses')}
          >
            <Compass size={15} aria-hidden="true" />
            {t(user.locale, 'learnMethodologyTab')}
          </button>
          <button
            id="learn-tab-lessons"
            type="button"
            role="tab"
            aria-selected={tab === 'lessons'}
            aria-controls="learn-panel-lessons"
            className={`eq-pill ${tab === 'lessons' ? 'eq-pill--active' : ''}`}
            onClick={() => setTab('lessons')}
          >
            <BookOpen size={15} aria-hidden="true" />
            {t(user.locale, 'lessonsTabLabel')} ({INTERACTIVE_LESSONS.length})
          </button>
          <button
            id="learn-tab-drills"
            type="button"
            role="tab"
            aria-selected={tab === 'drills'}
            aria-controls="learn-panel-drills"
            className={`eq-pill ${tab === 'drills' ? 'eq-pill--active' : ''}`}
            onClick={() => setTab('drills')}
          >
            <Target size={15} aria-hidden="true" />
            {t(user.locale, 'learnDrillsTab')} ({PUZZLE_BANK.length})
          </button>
          <button
            id="learn-tab-srs"
            type="button"
            role="tab"
            aria-selected={tab === 'srs'}
            aria-controls="learn-panel-srs"
            className={`eq-pill ${tab === 'srs' ? 'eq-pill--active' : ''}`}
            onClick={() => setTab('srs')}
          >
            <Repeat size={15} aria-hidden="true" />
            {t(user.locale, 'learnSrsTab')} ({dueIds.length})
          </button>
        </div>
      </div>

      {/* TAB: BRANCHING INTERACTIVE LESSONS */}
      {tab === 'lessons' && (
        <div
          id="learn-panel-lessons"
          role="tabpanel"
          aria-labelledby="learn-tab-lessons"
          className="eq-stack"
        >
          <InteractiveLessonRunner
            onLessonComplete={markLessonCompleted}
            onLaunchCapstone={(intent: LessonCapstoneIntent) =>
              openArenaWithIntent({
                tab: 'ai',
                startFen: intent.startFen,
                botId: intent.botId,
                playerColor: intent.playerColor,
                sourceLabel: intent.sourceLabel,
                unratedPractice: intent.unratedPractice,
              })
            }
          />
        </div>
      )}

      {/* TAB 1: FEATURED ACADEMY CAROUSEL + 4 METHODOLOGIES */}
      {tab === 'courses' && (
        <div
          id="learn-panel-courses"
          role="tabpanel"
          aria-labelledby="learn-tab-courses"
          className="eq-stack-lg"
        >
          {/* Signature Forest Showcase Card */}
          <div className="eq-card eq-card--forest" style={{ padding: 0 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                alignItems: 'center',
              }}
            >
              <img
                src={academyBookImg}
                width={1152}
                height={864}
                decoding="async"
                loading="lazy"
                alt={
                  es
                    ? 'Libro de estudio interactivo de ajedrez con tablero y piezas'
                    : 'Interactive chess study book with pieces and board'
                }
                style={{
                  width: '100%',
                  height: '100%',
                  minHeight: 230,
                  maxHeight: 280,
                  objectFit: 'cover',
                }}
              />
              <div style={{ padding: '26px 26px', minWidth: 0 }} className="eq-stack">
                <div className="eq-row-between" style={{ gap: 8 }}>
                  <span
                    className="eq-badge"
                    style={{ background: 'rgba(255,255,255,0.14)', color: '#ffffff' }}
                  >
                    <Bookmark size={12} aria-hidden="true" />
                    {es
                      ? `Módulo ${carouselIdx + 1} de ${ROADMAP_NODES.length}`
                      : `Module ${carouselIdx + 1} of ${ROADMAP_NODES.length}`}
                  </span>
                  <div className="eq-row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="eq-icon-circle eq-icon-circle--sm eq-icon-circle--on-hero"
                      aria-label={es ? 'Módulo anterior' : 'Previous module'}
                      onClick={() =>
                        setCarouselIdx(
                          (i) => (i - 1 + ROADMAP_NODES.length) % ROADMAP_NODES.length,
                        )
                      }
                    >
                      <ArrowLeft size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="eq-icon-circle eq-icon-circle--sm eq-icon-circle--on-hero"
                      aria-label={es ? 'Siguiente módulo' : 'Next module'}
                      onClick={() =>
                        setCarouselIdx((i) => (i + 1) % ROADMAP_NODES.length)
                      }
                    >
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div>
                  <h2 style={{ fontSize: '1.55rem' }}>
                    {featuredNode.title[user.locale]}
                  </h2>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-on-hero-muted)', marginTop: 6 }}>
                    {featuredNode.subtitle[user.locale]} · {featuredNode.puzzleIds.length}{' '}
                    {t(user.locale, 'drills').toLowerCase()} · +{featuredNode.xp} XP
                  </p>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--hero-outline"
                  onClick={() => startRoadmapNode(featuredNode.id)}
                >
                  <span>{es ? 'Abrir lección interactiva' : 'Launch interactive module'}</span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* 4 Training Methodologies */}
          <div className="eq-grid-2">
            {sortedMethods.map((m) => {
              const active = user.preferredMethodology === m.id;
              const match = user.methodologyScores[m.id] ?? 75;
              return (
                <div
                  key={m.id}
                  className="eq-card"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 16,
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    boxShadow: active ? 'var(--shadow-sm)' : undefined,
                  }}
                >
                  <div className="eq-stack-sm">
                    <div className="eq-row-between" style={{ gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <h2 style={{ fontSize: '1.1rem' }}>{m.name[user.locale]}</h2>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {m.inspiredBy}
                        </div>
                      </div>
                      <span className="eq-badge eq-badge--coral" style={{ flexShrink: 0 }}>
                        {tf(user.locale, 'onboardingMatchPercent', { pct: match })}
                      </span>
                    </div>

                    <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                      {m.description[user.locale]}
                    </p>

                    <div className="eq-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {m.focus[user.locale].map((f) => (
                        <span key={f} className="eq-badge eq-badge--forest">
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="eq-row" style={{ gap: 8 }}>
                    {active ? (
                      <span
                        className="eq-btn eq-btn--sm"
                        style={{
                          flex: 1,
                          background: 'var(--bg-forest-subtle)',
                          color: 'var(--text-accent)',
                        }}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        {t(user.locale, 'learnActiveMethodology')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="eq-btn eq-btn--outline eq-btn--sm"
                        style={{ flex: 1 }}
                        onClick={() => setMethodology(m.id)}
                      >
                        {t(user.locale, 'learnSelectMethodology')}
                      </button>
                    )}

                    <button
                      type="button"
                      className="eq-btn eq-btn--primary eq-btn--sm"
                      onClick={() => {
                        setDrillFilter(m.id);
                        setTab('drills');
                      }}
                    >
                      {t(user.locale, 'learnDrillsTab')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: FULL DRILL LIBRARY */}
      {tab === 'drills' && (
        <div
          id="learn-panel-drills"
          role="tabpanel"
          aria-labelledby="learn-tab-drills"
          className="eq-stack"
        >
          <div
            className="eq-scroll-pills"
            role="group"
            aria-label={t(user.locale, 'learnDifficultyFilter')}
          >
            <button
              type="button"
              aria-pressed={drillFilter === 'all'}
              className={`eq-pill ${drillFilter === 'all' ? 'eq-pill--forest' : ''}`}
              onClick={() => setDrillFilter('all')}
            >
              {t(user.locale, 'allDrills')} ({PUZZLE_BANK.length})
            </button>
            {METHODOLOGIES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={drillFilter === m.id}
                className={`eq-pill ${drillFilter === m.id ? 'eq-pill--forest' : ''}`}
                onClick={() => setDrillFilter(m.id)}
              >
                {m.name[user.locale]}
              </button>
            ))}
          </div>

          {filteredDrills.length === 0 ? (
            <div className="eq-empty-state">
              <div className="eq-empty-state-icon">
                <Target size={22} aria-hidden="true" />
              </div>
              <div className="eq-empty-state-title">{t(user.locale, 'learnEmptyDrillsTitle')}</div>
              <div className="eq-empty-state-desc">{t(user.locale, 'learnEmptyDrillsBody')}</div>
              <div className="eq-empty-state-actions">
                <button
                  type="button"
                  className="eq-btn eq-btn--primary eq-btn--sm"
                  onClick={() => setDrillFilter('all')}
                >
                  {t(user.locale, 'learnBrowseDrills')}
                </button>
              </div>
            </div>
          ) : (
            <div className="eq-grid-3">
              {filteredDrills.map((p) => {
                const done = user.completedPuzzles.includes(p.id);
                const card = user.srsCards[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => startSinglePuzzle(p.id)}
                    className="eq-card eq-card--interactive"
                    style={{
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                      borderColor: done ? 'var(--eq-best)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="eq-row-between" style={{ gap: 8 }}>
                      <span className="eq-badge eq-badge--forest">
                        {p.theme[user.locale]}
                      </span>
                      <span
                        className="eq-mono"
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          color: done ? 'var(--text-accent)' : 'var(--text-muted)',
                        }}
                      >
                        {done ? '✓' : `Elo ${p.elo}`}
                      </span>
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.96rem', marginBottom: 4 }}>
                        {p.title[user.locale]}
                      </div>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {p.coachIntro[user.locale]}
                      </p>
                    </div>
                    <div className="eq-row-between" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      <span>
                        {card
                          ? es
                            ? `Repeticiones SRS: ${card.repetitions}`
                            : `SRS reps: ${card.repetitions}`
                          : es
                            ? 'Nuevo patrón'
                            : 'New pattern'}
                      </span>
                      <span style={{ fontWeight: 700, color: 'var(--text-accent)' }}>
                        {es ? 'Practicar →' : 'Drill →'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SM-2 SPACED REPETITION ENGINE */}
      {tab === 'srs' && (
        <div
          id="learn-panel-srs"
          role="tabpanel"
          aria-labelledby="learn-tab-srs"
          className="eq-card eq-stack"
          style={{ padding: 26 }}
        >
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <span className="eq-badge eq-badge--coral">SM-2</span>
              <h2 style={{ fontSize: '1.4rem', marginTop: 8 }}>
                {es ? 'Repetición espaciada de patrones' : 'Spaced repetition pattern mastery'}
              </h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                {es
                  ? 'Cada ejercicio resuelto se programa automáticamente según tu precisión con el algoritmo SM-2.'
                  : 'Every solved drill is scheduled automatically using SM-2 ease and interval curves.'}
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="eq-display-kicker">{es ? 'Dominio global' : 'Overall mastery'}</div>
              <div className="eq-mono" style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--text-accent)' }}>
                {masteryPct}%
              </div>
            </div>
          </div>

          <div className="eq-progress-track">
            <div className="eq-progress-fill" style={{ width: `${masteryPct}%` }} />
          </div>

          <div className="eq-grid-3">
            <div className="eq-card eq-card--subtle">
              <div className="eq-display-kicker">{t(user.locale, 'srsDue')}</div>
              <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4 }}>
                {dueIds.length}
              </div>
            </div>
            <div className="eq-card eq-card--subtle">
              <div className="eq-display-kicker">{es ? 'Entrenados' : 'Tracked cards'}</div>
              <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4 }}>
                {Object.keys(user.srsCards).length}/{PUZZLE_BANK.length}
              </div>
            </div>
            <div className="eq-card eq-card--subtle">
              <div className="eq-display-kicker">{t(user.locale, 'profilePuzzlesSolved')}</div>
              <div className="eq-mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4 }}>
                {user.completedPuzzles.length}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--lg"
            onClick={startSrsSession}
          >
            <Repeat size={17} aria-hidden="true" />
            {dueIds.length > 0
              ? `${t(user.locale, 'startSrsReview')} (${dueIds.length})`
              : es
                ? 'Entrenar 4 patrones nuevos'
                : 'Train 4 fresh patterns'}
          </button>
        </div>
      )}

      {/* Completion Celebration Modal */}
      <Modal
        open={Boolean(completionModal)}
        onClose={() => setCompletionModal(null)}
        title={es ? '¡Sesión dominada!' : 'Session mastered!'}
        closeLabel={t(user.locale, 'modalClose')}
      >
        {completionModal && (
          <div className="eq-stack" style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  background: 'var(--bg-gold-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Trophy size={32} color="var(--text-gold)" aria-hidden="true" />
              </div>
            </div>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              <strong>{completionModal.title}</strong> ·{' '}
              {completionModal.mistakes === 0
                ? es
                  ? '100% de precisión impecable.'
                  : 'Flawless 100% accuracy.'
                : es
                  ? `${completionModal.mistakes} errores corregidos.`
                  : `${completionModal.mistakes} mistakes corrected.`}
            </p>
            <div className="eq-grid-2" style={{ gap: 10 }}>
              <div className="eq-card eq-card--subtle">
                <div className="eq-display-kicker">XP</div>
                <div className="eq-mono" style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-gold)' }}>
                  +{completionModal.xp}
                </div>
              </div>
              <div className="eq-card eq-card--subtle">
                <div className="eq-display-kicker">{t(user.locale, 'puzzleRatingLabel')}</div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    color:
                      completionModal.ratingDelta >= 0
                        ? 'var(--text-accent)'
                        : 'var(--text-danger)',
                  }}
                >
                  {completionModal.puzzleRating}{' '}
                  <span style={{ fontSize: '0.9rem' }}>
                    ({completionModal.ratingDelta >= 0
                      ? `+${completionModal.ratingDelta}`
                      : completionModal.ratingDelta})
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="eq-btn eq-btn--primary eq-btn--full"
              onClick={() => setCompletionModal(null)}
            >
              {es ? 'Continuar' : 'Continue'}
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
};
