import { Chess, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { HISTORICAL_BOTS } from '../../data/bots/historicalBots';
import {
  INTERACTIVE_LESSONS,
  getInteractiveLessonById,
  getInteractiveLessonsByModule,
} from '../../data/interactiveLessons';
import { ROADMAP_NODES } from '../../data/roadmap';
import {
  computeLessonTelemetry,
  createLessonSession,
  evaluateLessonMove,
  getCurrentLessonStep,
  getLessonBestBranches,
  getLessonProgressPct,
  getLessonStepHint,
  getLessonStepPrompt,
  type InteractiveLesson,
} from '../training/LessonEngine';

function uciToMove(uci: string): { from: Square; to: Square; promotion?: string } {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: uci.length === 5 ? uci[4] : undefined,
  };
}

describe('Curated Interactive Lessons Dataset Integrity', () => {
  const validBotIds = new Set(HISTORICAL_BOTS.map((bot) => bot.id));
  const validRoadmapIds = new Set(ROADMAP_NODES.map((node) => node.id));

  it('contains all 6 required multi-stage lessons mapped to valid roadmap modules and historical bots', () => {
    expect(INTERACTIVE_LESSONS).toHaveLength(6);

    const expectedBotPairs: Record<string, string> = {
      'lesson-italian-center': 'benjamin-franklin',
      'lesson-knight-forks': 'leo-tolstoy',
      'lesson-pins-skewers': 'alan-turing',
      'lesson-back-rank-luft': 'napoleon-bonaparte',
      'lesson-sicilian-tactics': 'stanley-kubrick',
      'lesson-rook-endgames': 'marcel-duchamp',
    };

    const seenLessonIds = new Set<string>();
    for (const lesson of INTERACTIVE_LESSONS) {
      expect(seenLessonIds.has(lesson.id)).toBe(false);
      seenLessonIds.add(lesson.id);

      expect(validRoadmapIds.has(lesson.moduleId)).toBe(true);
      expect(validBotIds.has(lesson.capstone.botId)).toBe(true);
      expect(lesson.capstone.botId).toBe(expectedBotPairs[lesson.id]);
      expect(lesson.steps.length).toBeGreaterThanOrEqual(2);
      expect(lesson.steps.length).toBeLessThanOrEqual(3);
      expect(lesson.difficultyElo).toBeGreaterThanOrEqual(600);
      expect(lesson.motif.trim().length).toBeGreaterThan(0);

      expect(getInteractiveLessonById(lesson.id)).toBe(lesson);
      expect(getInteractiveLessonsByModule(lesson.moduleId)).toContain(lesson);
    }

    expect(Object.keys(expectedBotPairs).every((id) => seenLessonIds.has(id))).toBe(true);
  });

  it('validates that every step FEN, branch uci, replyUci, refutationSan, and capstone FEN is 100% FIDE-legal on chess.js', () => {
    for (const lesson of INTERACTIVE_LESSONS) {
      const stepIds = new Set(lesson.steps.map((step) => step.id));
      expect(stepIds.size).toBe(lesson.steps.length);

      // Capstone FEN must be valid, not already game over, and match playerColor to move.
      const capstoneChess = new Chess(lesson.capstone.fen);
      expect(
        capstoneChess.isGameOver(),
        `Capstone FEN for ${lesson.id} should not already be game over`,
      ).toBe(false);
      expect(
        capstoneChess.turn(),
        `Capstone FEN side-to-move for ${lesson.id} should match playerColor`,
      ).toBe(lesson.capstone.playerColor);

      for (const step of lesson.steps) {
        const stepChess = new Chess(step.fen);
        expect(
          stepChess.isGameOver(),
          `Step ${step.id} in ${lesson.id} should not already be game over`,
        ).toBe(false);
        expect(
          stepChess.turn(),
          `Step ${step.id} orientation should match FEN side-to-move`,
        ).toBe(step.orientation);

        const hasBest = step.branches.some((branch) => branch.grade === 'best');
        const hasPlayable = step.branches.some((branch) => branch.grade === 'playable');
        const hasMistake = step.branches.some((branch) => branch.grade === 'mistake');
        expect(hasBest, `${step.id} must have a best branch`).toBe(true);
        expect(hasPlayable, `${step.id} must have a playable branch`).toBe(true);
        expect(hasMistake, `${step.id} must have a mistake branch`).toBe(true);

        const seenBranchUcis = new Set<string>();
        for (const branch of step.branches) {
          const normalizedUci = branch.uci.toLowerCase();
          expect(
            seenBranchUcis.has(normalizedUci),
            `Duplicate branch UCI ${branch.uci} in ${step.id}`,
          ).toBe(false);
          seenBranchUcis.add(normalizedUci);

          const sim = new Chess(step.fen);
          const playerMove = sim.move(uciToMove(branch.uci));
          expect(
            playerMove,
            `Illegal branch UCI "${branch.uci}" in ${lesson.id}/${step.id} (${step.fen})`,
          ).not.toBeNull();

          if (branch.replyUci) {
            const replyMove = sim.move(uciToMove(branch.replyUci));
            expect(
              replyMove,
              `Illegal replyUci "${branch.replyUci}" after "${branch.uci}" in ${lesson.id}/${step.id} (${sim.fen()})`,
            ).not.toBeNull();
          }

          if (branch.refutationSan) {
            const refSim = new Chess(step.fen);
            expect(refSim.move(uciToMove(branch.uci))).not.toBeNull();
            const refMove = refSim.move(branch.refutationSan);
            expect(
              refMove,
              `Illegal refutationSan "${branch.refutationSan}" after "${branch.uci}" in ${lesson.id}/${step.id}`,
            ).not.toBeNull();
          }

          if (branch.nextStepId) {
            expect(
              stepIds.has(branch.nextStepId),
              `Unknown nextStepId "${branch.nextStepId}" in ${lesson.id}/${step.id}`,
            ).toBe(true);
          }
        }
      }
    }
  });

  it('maintains EN and ES copy parity with zero em dashes across all lessons', () => {
    const emDash = '\u2014';

    for (const lesson of INTERACTIVE_LESSONS) {
      const texts: string[] = [
        lesson.titleEn,
        lesson.titleEs,
        lesson.summaryEn,
        lesson.summaryEs,
        lesson.capstone.goalEn,
        lesson.capstone.goalEs,
      ];

      for (const step of lesson.steps) {
        texts.push(
          step.promptEn,
          step.promptEs,
          step.hintEn,
          step.hintEs,
          step.defaultMistakeEn,
          step.defaultMistakeEs,
        );
        for (const branch of step.branches) {
          texts.push(branch.feedbackEn, branch.feedbackEs);
        }
      }

      for (const text of texts) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text.includes(emDash), `Found forbidden em dash in: "${text}"`).toBe(false);
      }
    }
  });
});

describe('LessonEngine State Machine', () => {
  const italianLesson = getInteractiveLessonById('lesson-italian-center')!;
  const backRankLesson = getInteractiveLessonById('lesson-back-rank-luft')!;

  it('creates an initial session at step 0 with step arrows and zero counters', () => {
    const session = createLessonSession(italianLesson);

    expect(session.lessonId).toBe('lesson-italian-center');
    expect(session.stepIndex).toBe(0);
    expect(session.currentFen).toBe(italianLesson.steps[0].fen);
    expect(session.completed).toBe(false);
    expect(session.attempts).toBe(0);
    expect(session.bestMovesFound).toBe(0);
    expect(session.playableMovesFound).toBe(0);
    expect(session.mistakes).toBe(0);
    expect(session.lastGrade).toBeNull();
    expect(session.lastFeedback).toBe('');
    expect(session.activeArrows).toEqual(italianLesson.steps[0].arrows);
    expect(session.motifsPracticed).toEqual([]);
    expect(getCurrentLessonStep(italianLesson, session)?.id).toBe('italian-step-1');
    expect(getLessonProgressPct(italianLesson, session)).toBe(0);
  });

  it('handles playable branches non-punitively with constructive coaching and stronger-move arrows', () => {
    const start = createLessonSession(italianLesson);
    const evalEn = evaluateLessonMove(italianLesson, start, 'd2d3', 'en');

    // Original state must not be mutated.
    expect(start.attempts).toBe(0);
    expect(start.playableMovesFound).toBe(0);

    expect(evalEn.accepted).toBe(false);
    expect(evalEn.grade).toBe('playable');
    expect(evalEn.stepCompleted).toBe(false);
    expect(evalEn.lessonCompleted).toBe(false);
    expect(evalEn.feedback.toLowerCase()).toContain('playable');
    expect(evalEn.nextState.stepIndex).toBe(0);
    expect(evalEn.nextState.currentFen).toBe(italianLesson.steps[0].fen);
    expect(evalEn.nextState.attempts).toBe(1);
    expect(evalEn.nextState.playableMovesFound).toBe(1);
    expect(evalEn.nextState.mistakes).toBe(0);
    expect(evalEn.nextState.lastGrade).toBe('playable');
    expect(evalEn.nextState.activeArrows.length).toBeGreaterThan(0);

    // Spanish localization works identically.
    const evalEs = evaluateLessonMove(italianLesson, start, 'd2d3', 'es');
    expect(evalEs.grade).toBe('playable');
    expect(evalEs.feedback).toBe(italianLesson.steps[0].branches[1].feedbackEs);
  });

  it('auto-generates a gold coaching arrow for a playable branch that defines no explicit arrows', () => {
    const syntheticLesson: InteractiveLesson = {
      ...italianLesson,
      steps: [
        {
          ...italianLesson.steps[0],
          branches: italianLesson.steps[0].branches.map((branch) =>
            branch.uci === 'd2d3' ? { ...branch, arrows: undefined } : branch,
          ),
        },
      ],
    };
    const start = createLessonSession(syntheticLesson);
    const res = evaluateLessonMove(syntheticLesson, start, 'd2d3', 'en');

    expect(res.grade).toBe('playable');
    expect(res.nextState.activeArrows).toEqual([{ from: 'c2', to: 'c3', color: 'gold' }]);
  });

  it('handles explicit mistake branches and unmatched legal moves with retry state', () => {
    const start = createLessonSession(italianLesson);

    // Explicit mistake branch: Bxf7+
    const explicitMistake = evaluateLessonMove(italianLesson, start, 'c4f7', 'en');
    expect(explicitMistake.accepted).toBe(false);
    expect(explicitMistake.grade).toBe('mistake');
    expect(explicitMistake.stepCompleted).toBe(false);
    expect(explicitMistake.lessonCompleted).toBe(false);
    expect(explicitMistake.feedback).toContain('Kxf7');
    expect(explicitMistake.nextState.stepIndex).toBe(0);
    expect(explicitMistake.nextState.mistakes).toBe(1);
    expect(explicitMistake.nextState.attempts).toBe(1);

    // Unmatched legal move: a2a3 (falls back to defaultMistakeEs)
    const fallbackMistake = evaluateLessonMove(
      italianLesson,
      explicitMistake.nextState,
      'a2a3',
      'es',
    );
    expect(fallbackMistake.accepted).toBe(false);
    expect(fallbackMistake.grade).toBe('mistake');
    expect(fallbackMistake.feedback).toBe(italianLesson.steps[0].defaultMistakeEs);
    expect(fallbackMistake.nextState.mistakes).toBe(2);
    expect(fallbackMistake.nextState.attempts).toBe(2);
    expect(fallbackMistake.nextState.stepIndex).toBe(0);
  });

  it('rejects illegal moves and malformed UCI without advancing or corrupting counters', () => {
    const start = createLessonSession(italianLesson);

    const illegal = evaluateLessonMove(italianLesson, start, 'e1e8', 'en');
    expect(illegal.accepted).toBe(false);
    expect(illegal.grade).toBe('mistake');
    expect(illegal.stepCompleted).toBe(false);
    expect(illegal.nextState.stepIndex).toBe(0);
    expect(illegal.nextState.attempts).toBe(0);
    expect(illegal.nextState.mistakes).toBe(0);

    const malformed = evaluateLessonMove(italianLesson, start, 'invalid', 'es');
    expect(malformed.accepted).toBe(false);
    expect(malformed.grade).toBe('mistake');
    expect(malformed.feedback).toContain('no es legal');
    expect(malformed.nextState.attempts).toBe(0);
  });

  it('advances across all steps on best moves, returns replyUci, and completes the lesson', () => {
    let state = createLessonSession(italianLesson);

    const step1 = evaluateLessonMove(italianLesson, state, 'c2c3', 'en');
    expect(step1.accepted).toBe(true);
    expect(step1.grade).toBe('best');
    expect(step1.replyUci).toBe('g8f6');
    expect(step1.stepCompleted).toBe(true);
    expect(step1.lessonCompleted).toBe(false);
    expect(step1.nextState.stepIndex).toBe(1);
    expect(step1.nextState.currentFen).toBe(italianLesson.steps[1].fen);
    expect(step1.nextState.motifsPracticed).toEqual(['opening-center']);
    expect(getLessonProgressPct(italianLesson, step1.nextState)).toBe(33);
    state = step1.nextState;

    const step2 = evaluateLessonMove(italianLesson, state, 'd2d4', 'en');
    expect(step2.accepted).toBe(true);
    expect(step2.replyUci).toBe('e5d4');
    expect(step2.stepCompleted).toBe(true);
    expect(step2.lessonCompleted).toBe(false);
    expect(step2.nextState.stepIndex).toBe(2);
    expect(step2.nextState.currentFen).toBe(italianLesson.steps[2].fen);
    state = step2.nextState;

    const step3 = evaluateLessonMove(italianLesson, state, 'c3d4', 'en');
    expect(step3.accepted).toBe(true);
    expect(step3.grade).toBe('best');
    expect(step3.replyUci).toBe('c5b4');
    expect(step3.stepCompleted).toBe(true);
    expect(step3.lessonCompleted).toBe(true);
    expect(step3.nextState.completed).toBe(true);
    expect(step3.nextState.bestMovesFound).toBe(3);
    expect(step3.nextState.motifsPracticed).toEqual(['opening-center']);
    expect(getCurrentLessonStep(italianLesson, step3.nextState)).toBeNull();
    expect(getLessonProgressPct(italianLesson, step3.nextState)).toBe(100);

    // Moves after completion are rejected cleanly.
    const postComplete = evaluateLessonMove(italianLesson, step3.nextState, 'c2c3', 'en');
    expect(postComplete.accepted).toBe(false);
    expect(postComplete.lessonCompleted).toBe(true);
  });

  it('accepts any legal immediate checkmate when the expected best move is a mate-in-1', () => {
    const start = createLessonSession(backRankLesson);

    // Step 1's authored best branch is d1d8 (Rd8#), but c1c8 (Rc8#) is also legal mate-in-1.
    const altMate = evaluateLessonMove(backRankLesson, start, 'c1c8', 'en');
    expect(altMate.accepted).toBe(true);
    expect(altMate.grade).toBe('best');
    expect(altMate.stepCompleted).toBe(true);
    expect(altMate.lessonCompleted).toBe(false);
    expect(altMate.feedback.toLowerCase()).toContain('checkmate');
    expect(altMate.nextState.stepIndex).toBe(1);
    expect(altMate.nextState.bestMovesFound).toBe(1);

    // Non-mate check/move (e.g. d1d7) is still graded as mistake.
    const nonMate = evaluateLessonMove(backRankLesson, start, 'd1d7', 'en');
    expect(nonMate.accepted).toBe(false);
    expect(nonMate.grade).toBe('mistake');
  });

  it('computes accurate non-punitive telemetry, stars, and unrated capstone launch intents', () => {
    // 1. Perfect run WITH playable exploration still awards 3 stars & 100% accuracy.
    let sPerfect = createLessonSession(italianLesson);
    sPerfect = evaluateLessonMove(italianLesson, sPerfect, 'd2d3', 'en').nextState; // playable
    sPerfect = evaluateLessonMove(italianLesson, sPerfect, 'c2c3', 'en').nextState; // best
    sPerfect = evaluateLessonMove(italianLesson, sPerfect, 'd2d4', 'en').nextState; // best
    sPerfect = evaluateLessonMove(italianLesson, sPerfect, 'c3d4', 'en').nextState; // best

    const perfectTelemetry = computeLessonTelemetry(italianLesson, sPerfect, 'en');
    expect(perfectTelemetry.accuracyPct).toBe(100);
    expect(perfectTelemetry.stars).toBe(3);
    expect(perfectTelemetry.motif).toBe('opening-center');
    expect(perfectTelemetry.capstoneIntent).toEqual({
      startFen: italianLesson.capstone.fen,
      botId: 'benjamin-franklin',
      playerColor: 'w',
      sourceLabel: italianLesson.titleEn,
      unratedPractice: true,
    });

    // Spanish sourceLabel check.
    const esTelemetry = computeLessonTelemetry(italianLesson, sPerfect, 'es');
    expect(esTelemetry.capstoneIntent.sourceLabel).toBe(italianLesson.titleEs);

    // 2. Run with 1 mistake (3 best, 1 mistake -> 75% accuracy -> 2 stars).
    let sTwoStars = createLessonSession(italianLesson);
    sTwoStars = evaluateLessonMove(italianLesson, sTwoStars, 'c4f7', 'en').nextState; // mistake
    sTwoStars = evaluateLessonMove(italianLesson, sTwoStars, 'c2c3', 'en').nextState; // best
    sTwoStars = evaluateLessonMove(italianLesson, sTwoStars, 'd2d4', 'en').nextState; // best
    sTwoStars = evaluateLessonMove(italianLesson, sTwoStars, 'c3d4', 'en').nextState; // best

    const twoStarTelemetry = computeLessonTelemetry(italianLesson, sTwoStars);
    expect(twoStarTelemetry.accuracyPct).toBe(75);
    expect(twoStarTelemetry.stars).toBe(2);

    // 3. Run with 4 mistakes (3 best, 4 mistakes -> 43% accuracy -> 1 star).
    let sOneStar = createLessonSession(italianLesson);
    for (let i = 0; i < 4; i++) {
      sOneStar = evaluateLessonMove(italianLesson, sOneStar, 'c4f7', 'en').nextState;
    }
    sOneStar = evaluateLessonMove(italianLesson, sOneStar, 'c2c3', 'en').nextState;
    sOneStar = evaluateLessonMove(italianLesson, sOneStar, 'd2d4', 'en').nextState;
    sOneStar = evaluateLessonMove(italianLesson, sOneStar, 'c3d4', 'en').nextState;

    const oneStarTelemetry = computeLessonTelemetry(italianLesson, sOneStar);
    expect(oneStarTelemetry.accuracyPct).toBe(43);
    expect(oneStarTelemetry.stars).toBe(1);
  });

  it('exposes localized step helpers and best-branch selectors for UI integration', () => {
    const step = italianLesson.steps[0];
    expect(getLessonStepPrompt(step, 'en')).toBe(step.promptEn);
    expect(getLessonStepPrompt(step, 'es')).toBe(step.promptEs);
    expect(getLessonStepHint(step, 'en')).toBe(step.hintEn);
    expect(getLessonStepHint(step, 'es')).toBe(step.hintEs);
    expect(getLessonBestBranches(step).map((branch) => branch.uci)).toEqual(['c2c3']);
  });
});
