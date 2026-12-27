import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GLICKO2_VOLATILITY,
  expectedGlicko2Score,
  updateGlicko2,
  updateSingleMatchGlicko2,
} from '../training/Glicko2';
import { updateGlicko2 as placementUpdateGlicko2 } from '../training/PlacementEngine';

describe('Glicko2 shared solver', () => {
  it('matches Mark Glickman canonical paper example within numerical tolerance', () => {
    // Glickman (2012) Example: player 1500 / RD 200 / sigma 0.06
    // Opponents: (1400, RD 30, win=1), (1550, RD 100, loss=0), (1700, RD 300, loss=0)
    const updated = updateGlicko2(
      { rating: 1500, rd: 200, volatility: DEFAULT_GLICKO2_VOLATILITY },
      [
        { opponentRating: 1400, opponentRd: 30, score: 1 },
        { opponentRating: 1550, opponentRd: 100, score: 0 },
        { opponentRating: 1700, opponentRd: 300, score: 0 },
      ],
    );

    expect(updated.rating).toBeCloseTo(1464.06, 1);
    expect(updated.rd).toBeCloseTo(151.52, 1);
    expect(updated.volatility).toBeCloseTo(0.05999, 4);
  });

  it('increases RD during an inactive rating period without changing rating', () => {
    const initial = { rating: 1320, rd: 120, volatility: 0.06 };
    const idle = updateGlicko2(initial, []);

    expect(idle.rating).toBe(initial.rating);
    expect(idle.rd).toBeGreaterThan(initial.rd);
    expect(idle.volatility).toBe(initial.volatility);
  });

  it('updates live single-match ratings cleanly via updateSingleMatchGlicko2', () => {
    const player = { rating: 1200, rd: 150, volatility: DEFAULT_GLICKO2_VOLATILITY };
    const stronger = { rating: 1450, rd: 70 };

    expect(expectedGlicko2Score(1200, 1450, 70)).toBeLessThan(0.3);
    expect(expectedGlicko2Score(1200, 1200, 70)).toBeCloseTo(0.5, 4);

    const afterWin = updateSingleMatchGlicko2(player, stronger, 1);
    const afterDraw = updateSingleMatchGlicko2(player, stronger, 0.5);
    const afterLoss = updateSingleMatchGlicko2(player, stronger, 0);

    expect(afterWin.rating).toBeGreaterThan(player.rating + 40);
    expect(afterDraw.rating).toBeGreaterThan(player.rating);
    expect(afterLoss.rating).toBeLessThan(player.rating);
    expect(afterWin.rd).toBeLessThan(player.rd);
  });

  it('keeps PlacementEngine updateGlicko2 re-export strictly identical', () => {
    expect(placementUpdateGlicko2).toBe(updateGlicko2);
  });
});
