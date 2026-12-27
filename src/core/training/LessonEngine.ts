/**
 * Branching Interactive Chess Lesson state-machine engine built on chess.js.
 *
 * Pure, framework-agnostic functions powering multi-stage interactive lessons:
 * - Grades learner moves into 'best', 'playable' (non-punitive coaching with arrows),
 *   or 'mistake' (specific refutation or default mistake feedback with retry).
 * - Automatically accepts any legal immediate checkmate when the expected best
 *   branch is a mate-in-1.
 * - Produces session telemetry (accuracy, stars, motif) and an unrated practice
 *   capstone Arena launch intent.
 */

import { Chess, type Square } from 'chess.js';
import type { Locale, PromotionPiece } from '../storage/types';

export interface LessonArrow {
  from: string;
  to: string;
  color?: 'accent' | 'gold' | 'coral';
}

export type LessonBranchGrade = 'best' | 'playable' | 'mistake';

export interface LessonMoveBranch {
  uci: string;
  grade: LessonBranchGrade;
  feedbackEn: string;
  feedbackEs: string;
  replyUci?: string;
  nextStepId?: string;
  refutationSan?: string;
  arrows?: LessonArrow[];
}

export interface LessonStep {
  id: string;
  fen: string;
  orientation: 'w' | 'b';
  promptEn: string;
  promptEs: string;
  hintEn: string;
  hintEs: string;
  highlightSquares?: string[];
  arrows?: LessonArrow[];
  branches: LessonMoveBranch[];
  defaultMistakeEn: string;
  defaultMistakeEs: string;
}

export interface LessonCapstone {
  fen: string;
  botId: string;
  playerColor: 'w' | 'b';
  goalEn: string;
  goalEs: string;
}

export interface InteractiveLesson {
  id: string;
  moduleId: string;
  motif: string;
  difficultyElo: number;
  titleEn: string;
  titleEs: string;
  summaryEn: string;
  summaryEs: string;
  steps: LessonStep[];
  capstone: LessonCapstone;
}

export interface LessonSessionState {
  lessonId: string;
  stepIndex: number;
  currentFen: string;
  completed: boolean;
  attempts: number;
  bestMovesFound: number;
  playableMovesFound: number;
  mistakes: number;
  lastGrade: LessonBranchGrade | null;
  lastFeedback: string;
  activeArrows: LessonArrow[];
  motifsPracticed: string[];
}

export interface LessonMoveEvaluation {
  nextState: LessonSessionState;
  accepted: boolean;
  grade: LessonBranchGrade;
  feedback: string;
  replyUci?: string;
  stepCompleted: boolean;
  lessonCompleted: boolean;
}

export interface LessonCapstoneIntent {
  startFen: string;
  botId: string;
  playerColor: 'w' | 'b';
  sourceLabel: string;
  unratedPractice: true;
}

export interface LessonTelemetry {
  accuracyPct: number;
  motif: string;
  stars: 1 | 2 | 3;
  capstoneIntent: LessonCapstoneIntent;
}

const UCI_PATTERN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function cloneArrows(arrows?: readonly LessonArrow[]): LessonArrow[] {
  if (!arrows || arrows.length === 0) return [];
  return arrows.map((arrow) => ({ ...arrow }));
}

function normalizeUci(uci: string): string {
  return uci.trim().toLowerCase();
}

function parseUci(
  uci: string,
): { from: Square; to: Square; promotion?: PromotionPiece } | null {
  const clean = normalizeUci(uci);
  if (!UCI_PATTERN.test(clean)) return null;
  return {
    from: clean.slice(0, 2) as Square,
    to: clean.slice(2, 4) as Square,
    promotion: clean.length === 5 ? (clean[4] as PromotionPiece) : undefined,
  };
}

function tryApplyUci(game: Chess, uci: string): boolean {
  const parsed = parseUci(uci);
  if (!parsed) return false;
  try {
    const move = game.move(parsed);
    return move !== null;
  } catch {
    return false;
  }
}

function isStepMateInOne(step: LessonStep): boolean {
  for (const branch of step.branches) {
    if (branch.grade !== 'best') continue;
    try {
      const probe = new Chess(step.fen);
      if (tryApplyUci(probe, branch.uci) && probe.isCheckmate()) {
        return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

function arrowFromUci(
  uci: string,
  color: LessonArrow['color'] = 'gold',
): LessonArrow | null {
  const parsed = parseUci(uci);
  if (!parsed) return null;
  return { from: parsed.from, to: parsed.to, color };
}

function buildStrongerMoveArrows(step: LessonStep): LessonArrow[] {
  const bestBranch = step.branches.find((branch) => branch.grade === 'best');
  if (!bestBranch) return cloneArrows(step.arrows);
  const arrow = arrowFromUci(bestBranch.uci, 'gold');
  return arrow ? [arrow] : cloneArrows(step.arrows);
}

function withMotif(motifs: readonly string[], motif: string): string[] {
  if (!motif) return [...motifs];
  return motifs.includes(motif) ? [...motifs] : [...motifs, motif];
}

function localizeBranchFeedback(branch: LessonMoveBranch, locale: Locale): string {
  return locale === 'es' ? branch.feedbackEs : branch.feedbackEn;
}

function resolveNextStepIndex(
  lesson: InteractiveLesson,
  currentIndex: number,
  nextStepId?: string,
): number {
  if (nextStepId) {
    const found = lesson.steps.findIndex((step) => step.id === nextStepId);
    if (found >= 0) return found;
  }
  return currentIndex + 1;
}

/**
 * Creates a fresh interactive lesson session positioned at step 0.
 */
export function createLessonSession(
  lesson: InteractiveLesson,
): LessonSessionState {
  const firstStep = lesson.steps[0];
  return {
    lessonId: lesson.id,
    stepIndex: 0,
    currentFen: firstStep ? firstStep.fen : '',
    completed: lesson.steps.length === 0,
    attempts: 0,
    bestMovesFound: 0,
    playableMovesFound: 0,
    mistakes: 0,
    lastGrade: null,
    lastFeedback: '',
    activeArrows: cloneArrows(firstStep?.arrows),
    motifsPracticed: [],
  };
}

/**
 * Evaluates a candidate UCI move against the current step of an interactive lesson.
 * Pure function: returns a new LessonSessionState without mutating inputs.
 */
export function evaluateLessonMove(
  lesson: InteractiveLesson,
  state: LessonSessionState,
  uci: string,
  locale: Locale,
): LessonMoveEvaluation {
  const step = lesson.steps[state.stepIndex];

  if (state.completed || !step) {
    const feedback =
      locale === 'es'
        ? 'Esta lección ya está completada.'
        : 'This lesson is already completed.';
    return {
      nextState: {
        ...state,
        activeArrows: cloneArrows(state.activeArrows),
        motifsPracticed: [...state.motifsPracticed],
      },
      accepted: false,
      grade: 'mistake',
      feedback,
      stepCompleted: false,
      lessonCompleted: state.completed,
    };
  }

  const normalized = normalizeUci(uci);
  let game: Chess;
  try {
    game = new Chess(state.currentFen || step.fen);
  } catch {
    game = new Chess(step.fen);
  }

  const isLegal = tryApplyUci(game, normalized);
  if (!isLegal) {
    const feedback =
      locale === 'es'
        ? 'Ese movimiento no es legal en esta posición. Intenta otra jugada.'
        : 'That move is not legal in this position. Try another move.';
    return {
      nextState: {
        ...state,
        lastGrade: 'mistake',
        lastFeedback: feedback,
        activeArrows: cloneArrows(step.arrows),
        motifsPracticed: [...state.motifsPracticed],
      },
      accepted: false,
      grade: 'mistake',
      feedback,
      stepCompleted: false,
      lessonCompleted: false,
    };
  }

  const matchedBranch = step.branches.find(
    (branch) => normalizeUci(branch.uci) === normalized,
  );

  // Accept any legal immediate checkmate when the step's expected best move is a mate-in-1.
  const isAlternateMateInOne =
    game.isCheckmate() &&
    isStepMateInOne(step) &&
    matchedBranch?.grade !== 'best';

  if (matchedBranch?.grade === 'best' || isAlternateMateInOne) {
    const primaryBest =
      matchedBranch?.grade === 'best'
        ? matchedBranch
        : step.branches.find((branch) => branch.grade === 'best');

    const replyUci =
      matchedBranch?.grade === 'best' ? matchedBranch.replyUci : undefined;
    if (replyUci) {
      tryApplyUci(game, replyUci);
    }

    const nextStepIndex = resolveNextStepIndex(
      lesson,
      state.stepIndex,
      primaryBest?.nextStepId,
    );
    const lessonCompleted = nextStepIndex >= lesson.steps.length;
    const nextStep = lessonCompleted ? undefined : lesson.steps[nextStepIndex];

    const feedback =
      matchedBranch?.grade === 'best'
        ? localizeBranchFeedback(matchedBranch, locale)
        : locale === 'es'
          ? '¡Jaque mate! Esa jugada también da mate inmediato.'
          : 'Checkmate! That move also delivers an immediate mate.';

    const nextArrows = lessonCompleted
      ? cloneArrows(matchedBranch?.arrows)
      : cloneArrows(nextStep?.arrows);

    const nextState: LessonSessionState = {
      ...state,
      stepIndex: lessonCompleted ? lesson.steps.length : nextStepIndex,
      currentFen: lessonCompleted ? game.fen() : nextStep!.fen,
      completed: lessonCompleted,
      attempts: state.attempts + 1,
      bestMovesFound: state.bestMovesFound + 1,
      lastGrade: 'best',
      lastFeedback: feedback,
      activeArrows: nextArrows,
      motifsPracticed: withMotif(state.motifsPracticed, lesson.motif),
    };

    return {
      nextState,
      accepted: true,
      grade: 'best',
      feedback,
      replyUci,
      stepCompleted: true,
      lessonCompleted,
    };
  }

  if (matchedBranch?.grade === 'playable') {
    const feedback = localizeBranchFeedback(matchedBranch, locale);
    const coachingArrows =
      matchedBranch.arrows && matchedBranch.arrows.length > 0
        ? cloneArrows(matchedBranch.arrows)
        : buildStrongerMoveArrows(step);

    const nextState: LessonSessionState = {
      ...state,
      attempts: state.attempts + 1,
      playableMovesFound: state.playableMovesFound + 1,
      lastGrade: 'playable',
      lastFeedback: feedback,
      activeArrows: coachingArrows,
      motifsPracticed: [...state.motifsPracticed],
    };

    return {
      nextState,
      accepted: false,
      grade: 'playable',
      feedback,
      replyUci: matchedBranch.replyUci,
      stepCompleted: false,
      lessonCompleted: false,
    };
  }

  // Mistake branch (either explicit refutation branch or unmatched legal move).
  const feedback = matchedBranch
    ? localizeBranchFeedback(matchedBranch, locale)
    : locale === 'es'
      ? step.defaultMistakeEs
      : step.defaultMistakeEn;

  const mistakeArrows =
    matchedBranch?.arrows && matchedBranch.arrows.length > 0
      ? cloneArrows(matchedBranch.arrows)
      : cloneArrows(step.arrows);

  const nextState: LessonSessionState = {
    ...state,
    attempts: state.attempts + 1,
    mistakes: state.mistakes + 1,
    lastGrade: 'mistake',
    lastFeedback: feedback,
    activeArrows: mistakeArrows,
    motifsPracticed: [...state.motifsPracticed],
  };

  return {
    nextState,
    accepted: false,
    grade: 'mistake',
    feedback,
    replyUci: matchedBranch?.replyUci,
    stepCompleted: false,
    lessonCompleted: false,
  };
}

/**
 * Computes non-punitive lesson telemetry (accuracy, star rating, motif) and
 * an unrated Arena capstone launch intent.
 *
 * Playable moves do not penalize accuracy or stars so learners are encouraged
 * to explore constructive alternatives before finding the strongest move.
 */
export function computeLessonTelemetry(
  lesson: InteractiveLesson,
  state: LessonSessionState,
  locale: Locale = 'en',
): LessonTelemetry {
  const gradedCount = state.bestMovesFound + state.mistakes;
  let accuracyPct: number;

  if (gradedCount === 0) {
    accuracyPct = state.playableMovesFound > 0 ? 85 : 0;
  } else {
    accuracyPct = Math.round((state.bestMovesFound / gradedCount) * 100);
  }

  let stars: 1 | 2 | 3;
  if (state.completed && state.mistakes === 0 && accuracyPct >= 90) {
    stars = 3;
  } else if (state.bestMovesFound > 0 && accuracyPct >= 60) {
    stars = 2;
  } else {
    stars = 1;
  }

  return {
    accuracyPct,
    motif: lesson.motif,
    stars,
    capstoneIntent: {
      startFen: lesson.capstone.fen,
      botId: lesson.capstone.botId,
      playerColor: lesson.capstone.playerColor,
      sourceLabel: locale === 'es' ? lesson.titleEs : lesson.titleEn,
      unratedPractice: true,
    },
  };
}

/** Returns the active LessonStep for the session, or null when completed. */
export function getCurrentLessonStep(
  lesson: InteractiveLesson,
  state: LessonSessionState,
): LessonStep | null {
  if (state.completed) return null;
  return lesson.steps[state.stepIndex] ?? null;
}

/** Returns localized prompt text for a lesson step. */
export function getLessonStepPrompt(step: LessonStep, locale: Locale): string {
  return locale === 'es' ? step.promptEs : step.promptEn;
}

/** Returns localized hint text for a lesson step. */
export function getLessonStepHint(step: LessonStep, locale: Locale): string {
  return locale === 'es' ? step.hintEs : step.hintEn;
}

/** Returns all 'best' branches defined for a lesson step. */
export function getLessonBestBranches(step: LessonStep): LessonMoveBranch[] {
  return step.branches.filter((branch) => branch.grade === 'best');
}

/** Computes completion percentage (0..100) for progress indicators. */
export function getLessonProgressPct(
  lesson: InteractiveLesson,
  state: LessonSessionState,
): number {
  if (lesson.steps.length === 0 || state.completed) return 100;
  return Math.min(
    100,
    Math.round((state.stepIndex / lesson.steps.length) * 100),
  );
}
