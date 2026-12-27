import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  RotateCcw,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules } from '../core/chess/ChessRules';
import { t, tf } from '../core/i18n/translations';
import type { BoardArrow, PromotionPiece } from '../core/storage/types';
import {
  computeLessonTelemetry,
  createLessonSession,
  evaluateLessonMove,
  getCurrentLessonStep,
  getLessonProgressPct,
  getLessonStepHint,
  getLessonStepPrompt,
  type InteractiveLesson,
  type LessonArrow,
  type LessonCapstoneIntent,
  type LessonSessionState,
} from '../core/training/LessonEngine';
import { getBotById } from '../data/bots/historicalBots';
import { INTERACTIVE_LESSONS } from '../data/interactiveLessons';
import { useApp } from '../state/AppContext';

export interface InteractiveLessonRunnerProps {
  onLessonComplete: (lessonId: string, xpBonus: number) => void;
  onLaunchCapstone: (intent: LessonCapstoneIntent) => void;
}

const LESSON_XP_REWARD = 60;

function mapLessonArrows(arrows: readonly LessonArrow[]): BoardArrow[] {
  return arrows.map((arrow) => ({
    from: arrow.from,
    to: arrow.to,
    color:
      arrow.color === 'coral'
        ? '#e07a5f'
        : arrow.color === 'gold'
          ? '#d69e2e'
          : '#2f855a',
  }));
}

export const InteractiveLessonRunner: React.FC<InteractiveLessonRunnerProps> = ({
  onLessonComplete,
  onLaunchCapstone,
}) => {
  const { user, ensureEngineReady } = useApp();
  const locale = user.locale;
  const completedIds = useMemo(
    () => new Set(user.completedLessonIds ?? []),
    [user.completedLessonIds],
  );

  const [activeLesson, setActiveLesson] = useState<InteractiveLesson | null>(null);
  const [session, setSession] = useState<LessonSessionState | null>(null);
  const [displayFen, setDisplayFen] = useState<string>('');
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [animatingReply, setAnimatingReply] = useState<boolean>(false);

  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedReportedRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current) {
        clearTimeout(replyTimerRef.current);
      }
    };
  }, []);

  const clearReplyTimer = () => {
    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setAnimatingReply(false);
  };

  const startLesson = (lesson: InteractiveLesson) => {
    clearReplyTimer();
    void ensureEngineReady();
    soundEngine.play('success');
    const fresh = createLessonSession(lesson);
    completedReportedRef.current = null;
    setActiveLesson(lesson);
    setSession(fresh);
    setDisplayFen(fresh.currentFen);
    setLastMove(null);
    setShowHint(false);
  };

  const handleBackToCatalog = () => {
    clearReplyTimer();
    soundEngine.play('click');
    setActiveLesson(null);
    setSession(null);
    setLastMove(null);
    setShowHint(false);
  };

  // ==================== CATALOG VIEW ====================
  if (!activeLesson || !session) {
    return (
      <div className="eq-stack eq-lesson-runner">
        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          {t(locale, 'lessonsSubtitle')}
        </p>

        <div className="eq-grid-2">
          {INTERACTIVE_LESSONS.map((lesson) => {
            const isDone = completedIds.has(lesson.id);
            const title = locale === 'es' ? lesson.titleEs : lesson.titleEn;
            const summary = locale === 'es' ? lesson.summaryEs : lesson.summaryEn;
            const capstoneBot = getBotById(lesson.capstone.botId);

            return (
              <div
                key={lesson.id}
                className="eq-card eq-card--interactive eq-stack-sm"
                style={{ justifyContent: 'space-between', gap: 12 }}
              >
                <div className="eq-stack-sm" style={{ gap: 8 }}>
                  <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className="eq-badge eq-badge--forest">{lesson.motif}</span>
                    <div className="eq-row" style={{ gap: 6 }}>
                      <span className="eq-badge eq-badge--gold eq-mono">
                        Elo {lesson.difficultyElo}
                      </span>
                      {isDone && (
                        <span className="eq-badge eq-badge--forest">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          {t(locale, 'lessonsCompletedBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  <h2 style={{ fontSize: '1.08rem', margin: 0 }}>{title}</h2>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {summary}
                  </p>
                </div>

                <div className="eq-stack-sm" style={{ gap: 8 }}>
                  <div
                    className="eq-row-between"
                    style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}
                  >
                    <span>
                      {tf(locale, 'lessonsStepsCount', { count: lesson.steps.length })}
                    </span>
                    {capstoneBot && (
                      <span>
                        {tf(locale, 'lessonsPlayCapstone', { bot: capstoneBot.name })}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`eq-btn ${isDone ? 'eq-btn--outline' : 'eq-btn--primary'} eq-btn--sm eq-btn--full`}
                    onClick={() => startLesson(lesson)}
                  >
                    <BookOpen size={15} aria-hidden="true" />
                    {isDone
                      ? t(locale, 'lessonsContinueBtn')
                      : t(locale, 'lessonsStartBtn')}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ==================== ACTIVE LESSON RUNNER ====================
  const lessonTitle = locale === 'es' ? activeLesson.titleEs : activeLesson.titleEn;
  const currentStep = getCurrentLessonStep(activeLesson, session);
  const progressPct = getLessonProgressPct(activeLesson, session);
  const telemetry = computeLessonTelemetry(activeLesson, session, locale);
  const capstoneBot = getBotById(activeLesson.capstone.botId);
  const capstoneBotName = capstoneBot?.name ?? activeLesson.capstone.botId;
  const capstoneGoal =
    locale === 'es' ? activeLesson.capstone.goalEs : activeLesson.capstone.goalEn;
  const boardArrows = mapLessonArrows(session.activeArrows);

  const handleBoardMove = (from: string, to: string, promotion?: PromotionPiece) => {
    if (session.completed || animatingReply) return;
    const uci = `${from}${to}${promotion ?? ''}`;
    const prevFen = session.currentFen;
    const evaluation = evaluateLessonMove(activeLesson, session, uci, locale);

    if (evaluation.accepted) {
      soundEngine.play('success');
      setShowHint(false);

      if (evaluation.replyUci) {
        const intermediate = new ChessRules(prevFen);
        intermediate.makeMove(from, to, promotion);
        setDisplayFen(intermediate.fen());
        setLastMove({ from, to });
        setAnimatingReply(true);

        const replyFrom = evaluation.replyUci.slice(0, 2);
        const replyTo = evaluation.replyUci.slice(2, 4);
        replyTimerRef.current = setTimeout(() => {
          replyTimerRef.current = null;
          setSession(evaluation.nextState);
          setDisplayFen(evaluation.nextState.currentFen);
          setLastMove({ from: replyFrom, to: replyTo });
          setAnimatingReply(false);
          soundEngine.play('move');
          if (
            evaluation.lessonCompleted &&
            completedReportedRef.current !== activeLesson.id
          ) {
            completedReportedRef.current = activeLesson.id;
            onLessonComplete(activeLesson.id, LESSON_XP_REWARD);
          }
        }, 520);
      } else {
        setSession(evaluation.nextState);
        setDisplayFen(evaluation.nextState.currentFen);
        setLastMove({ from, to });
        if (
          evaluation.lessonCompleted &&
          completedReportedRef.current !== activeLesson.id
        ) {
          completedReportedRef.current = activeLesson.id;
          onLessonComplete(activeLesson.id, LESSON_XP_REWARD);
        }
      }
      return;
    }

    if (evaluation.grade === 'playable') {
      soundEngine.play('move');
    } else {
      soundEngine.play('error');
    }
    setSession(evaluation.nextState);
    setDisplayFen(evaluation.nextState.currentFen);
  };

  const feedbackGradeClass =
    session.lastGrade === 'best'
      ? 'eq-lesson-feedback--best'
      : session.lastGrade === 'playable'
        ? 'eq-lesson-feedback--playable'
        : session.lastGrade === 'mistake'
          ? 'eq-lesson-feedback--mistake'
          : '';

  const feedbackGradeHeading =
    session.lastGrade === 'best'
      ? t(locale, 'lessonsBestMove')
      : session.lastGrade === 'playable'
        ? t(locale, 'lessonsPlayableAlternative')
        : session.lastGrade === 'mistake'
          ? t(locale, 'lessonsTryAgain')
          : '';

  return (
    <div className="eq-stack eq-lesson-runner eq-animate-in">
      {/* Top Bar */}
      <div className="eq-row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="eq-btn eq-btn--ghost eq-btn--sm"
          onClick={handleBackToCatalog}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t(locale, 'lessonsBackToList')}
        </button>

        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="eq-badge eq-badge--forest">{activeLesson.motif}</span>
          <span className="eq-badge eq-badge--gold eq-mono">
            {tf(locale, 'lessonsStepProgress', {
              current: Math.min(session.stepIndex + 1, activeLesson.steps.length),
              total: activeLesson.steps.length,
            })}
          </span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="eq-progress-track" aria-hidden="true">
        <div className="eq-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="eq-grid-12">
        {/* Left: Interactive ChessBoard */}
        <div className="eq-col-7">
          <div className="eq-board-stage">
            <div style={{ flex: 1 }}>
              <ChessBoard
                fen={displayFen || session.currentFen}
                orientation={
                  currentStep?.orientation ?? activeLesson.capstone.playerColor
                }
                boardTheme={user.boardTheme}
                showCoordinates={user.showCoordinates}
                interactive={!session.completed && !animatingReply}
                allowedColor={
                  currentStep?.orientation ?? activeLesson.capstone.playerColor
                }
                lastMove={lastMove}
                arrows={boardArrows}
                locale={locale}
                onMove={handleBoardMove}
              />
            </div>
          </div>
        </div>

        {/* Right: Step Prompt, Coaching Feedback, or Completion Card */}
        <div className="eq-col-5 eq-stack">
          <div className="eq-card eq-stack" style={{ gap: 12 }}>
            <div>
              <div className="eq-display-kicker" style={{ marginBottom: 4 }}>
                {t(locale, 'lessonsTabLabel')}
              </div>
              <h2 style={{ fontSize: '1.25rem', margin: 0 }}>{lessonTitle}</h2>
            </div>

            {!session.completed && currentStep && (
              <>
                <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {getLessonStepPrompt(currentStep, locale)}
                </p>

                {animatingReply && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="eq-lesson-feedback eq-lesson-feedback--best"
                  >
                    <strong>{t(locale, 'lessonsBestMove')}</strong>
                    <span>{t(locale, 'lessonsOpponentReply')}</span>
                  </div>
                )}

                {!animatingReply && session.lastFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`eq-lesson-feedback ${feedbackGradeClass}`}
                  >
                    <strong>{feedbackGradeHeading}</strong>
                    <span>{session.lastFeedback}</span>
                  </div>
                )}

                {showHint && (
                  <div
                    className="eq-card eq-card--subtle"
                    style={{
                      padding: 12,
                      fontSize: '0.84rem',
                      color: 'var(--text-primary)',
                      background: 'var(--bg-gold-subtle)',
                      border: '1px solid var(--accent-gold)',
                    }}
                  >
                    {getLessonStepHint(currentStep, locale)}
                  </div>
                )}

                <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => setShowHint((prev) => !prev)}
                  >
                    <Lightbulb size={15} aria-hidden="true" />
                    {showHint
                      ? t(locale, 'lessonsHideHintBtn')
                      : t(locale, 'lessonsHintBtn')}
                  </button>

                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm"
                    onClick={() => startLesson(activeLesson)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {t(locale, 'lessonsReplayBtn')}
                  </button>
                </div>
              </>
            )}

            {/* Completion Summary & 1-Click Capstone Launch */}
            {session.completed && (
              <div className="eq-stack" style={{ gap: 14 }}>
                <div
                  className="eq-lesson-feedback eq-lesson-feedback--best"
                  role="status"
                  aria-live="polite"
                >
                  <div className="eq-row" style={{ gap: 8 }}>
                    <Trophy size={18} aria-hidden="true" />
                    <strong>{t(locale, 'lessonsCompleteTitle')}</strong>
                  </div>
                  {session.lastFeedback && <span>{session.lastFeedback}</span>}
                </div>

                <div className="eq-grid-2" style={{ gap: 10 }}>
                  <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                    <div className="eq-display-kicker">
                      {t(locale, 'lessonsAccuracyLabel')}
                    </div>
                    <div
                      className="eq-mono"
                      style={{
                        fontSize: '1.35rem',
                        fontWeight: 700,
                        color: 'var(--text-accent)',
                        marginTop: 4,
                      }}
                    >
                      {telemetry.accuracyPct}%
                    </div>
                  </div>

                  <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                    <div className="eq-display-kicker">
                      {t(locale, 'lessonsStarsLabel')}
                    </div>
                    <div
                      className="eq-row"
                      style={{ gap: 4, marginTop: 6 }}
                      aria-label={tf(locale, 'lessonsStarsAria', {
                        stars: telemetry.stars,
                      })}
                    >
                      {[1, 2, 3].map((idx) => (
                        <Star
                          key={idx}
                          size={18}
                          aria-hidden="true"
                          color={
                            idx <= telemetry.stars
                              ? 'var(--text-gold)'
                              : 'var(--text-muted)'
                          }
                          fill={
                            idx <= telemetry.stars ? 'var(--text-gold)' : 'none'
                          }
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
                  <div className="eq-display-kicker" style={{ marginBottom: 4 }}>
                    {t(locale, 'lessonsCapstoneGoalLabel')}
                  </div>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {capstoneGoal}
                  </p>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--lg eq-btn--full"
                  onClick={() => onLaunchCapstone(telemetry.capstoneIntent)}
                >
                  <Swords size={18} aria-hidden="true" />
                  {tf(locale, 'lessonsPlayCapstone', { bot: capstoneBotName })}
                </button>

                <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    style={{ flex: 1 }}
                    onClick={() => startLesson(activeLesson)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {t(locale, 'lessonsReplayBtn')}
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost eq-btn--sm"
                    style={{ flex: 1 }}
                    onClick={handleBackToCatalog}
                  >
                    {t(locale, 'lessonsBackToList')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
