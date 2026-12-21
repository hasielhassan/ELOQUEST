import type { SrsCard } from '../storage/types';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * SM-2 Spaced Repetition Scheduler for tactical patterns and opening traps.
 * quality: 0..5 (0-2 = lapse/relearn, 3 = hard, 4 = good, 5 = instant/perfect)
 */
export function reviewSrsCard(
  existing: SrsCard | undefined,
  itemId: string,
  quality: number,
  now: number = Date.now(),
): SrsCard {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  const prev: SrsCard = existing ?? {
    itemId,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    dueAt: now,
    lastReviewedAt: now,
    lapses: 0,
  };

  let repetitions = prev.repetitions;
  let intervalDays = prev.intervalDays;
  let lapses = prev.lapses;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
    lapses += 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 4;
    } else {
      intervalDays = Math.round(intervalDays * prev.easeFactor);
    }
    repetitions += 1;
  }

  const nextEase = Math.max(
    1.3,
    prev.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),
  );

  return {
    itemId,
    repetitions,
    intervalDays,
    easeFactor: Number(nextEase.toFixed(2)),
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    lapses,
  };
}

export function getDueCardIds(
  cards: Record<string, SrsCard>,
  allItemIds: string[],
  now: number = Date.now(),
): string[] {
  return allItemIds.filter((id) => {
    const card = cards[id];
    if (!card) return false;
    return card.dueAt <= now;
  });
}

export function getMasteryPercent(
  cards: Record<string, SrsCard>,
  allItemIds: string[],
): number {
  if (allItemIds.length === 0) return 0;
  let score = 0;
  for (const id of allItemIds) {
    const card = cards[id];
    if (!card) continue;
    score += Math.min(1, card.repetitions / 3);
  }
  return Math.round((score / allItemIds.length) * 100);
}
