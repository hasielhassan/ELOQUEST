import { Chess } from 'chess.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserPromptApiProvider,
  buildBotBanterPrompt,
  buildMoveCoachPrompt,
  CoachLlmService,
  type CoachLlmProvider,
  explainMoveWithCoach,
  generateBotBanterWithCoach,
  probeAvailableTiers,
  validateCoachOutputAgainstFacts,
} from '../ai/CoachLlmService';
import { extractMoveFacts, type MoveFacts } from '../training/ChessFactExtractor';
import { narrateMoveFacts } from '../training/CoachAdvisor';
import { HISTORICAL_BOTS } from '../../data/bots/historicalBots';

function makeForkFacts(): { fenBefore: string; fenAfter: string; facts: MoveFacts } {
  // White knight b5 -> c7+ forks Black King on e8 and Rook on a8
  const fenBefore = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 12';
  const chess = new Chess(fenBefore);
  const mv = chess.move({ from: 'b5', to: 'c7' });
  if (!mv) throw new Error('Expected legal test move b5c7');
  const fenAfter = chess.fen();

  const facts = extractMoveFacts({
    fenBefore,
    fenAfter,
    playedUci: 'b5c7',
    playedSan: mv.san, // Nxc7+
    bestUci: 'b5c7',
    bestSan: mv.san,
    pvUci: ['b5c7', 'e8d7', 'c7a8'],
    evalBeforeCp: 500,
    evalAfterCp: 500,
    quality: 'best',
  });
  return { fenBefore, fenAfter, facts };
}

function makePinFacts(): { fenBefore: string; fenAfter: string; facts: MoveFacts } {
  // White bishop f1 -> b5 pins Nc6 to Ke8 (not a check)
  const fenBefore = 'r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4';
  const chess = new Chess(fenBefore);
  const mv = chess.move({ from: 'f1', to: 'b5' });
  if (!mv) throw new Error('Expected legal test move f1b5');
  const fenAfter = chess.fen();

  const facts = extractMoveFacts({
    fenBefore,
    fenAfter,
    playedUci: 'f1b5',
    playedSan: mv.san, // Bb5
    bestUci: 'f1b5',
    bestSan: mv.san,
    evalBeforeCp: 40,
    evalAfterCp: 40,
    quality: 'best',
  });
  return { fenBefore, fenAfter, facts };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as Record<string, unknown>)['LanguageModel'];
});

describe('CoachLlmService prompt builders & anti-hallucination validator', () => {
  it('builds MoveFacts-only prompts that NEVER include raw FEN strings', () => {
    const { fenBefore, fenAfter, facts } = makeForkFacts();
    const enPrompt = buildMoveCoachPrompt(facts, 'en');
    const esPrompt = buildMoveCoachPrompt(facts, 'es');

    expect(enPrompt).not.toContain(fenBefore);
    expect(enPrompt).not.toContain(fenAfter);
    expect(enPrompt).not.toContain('r3k2r');
    expect(enPrompt).toContain('Nxc7+');
    expect(enPrompt).toContain('fork');

    expect(esPrompt).not.toContain(fenBefore);
    expect(esPrompt).not.toContain('r3k2r');
    expect(esPrompt).toContain('Nxc7+');

    const bot = HISTORICAL_BOTS[0];
    const banterPrompt = buildBotBanterPrompt(bot, facts, 'brilliant', 'en');
    expect(banterPrompt).not.toContain(fenBefore);
    expect(banterPrompt).not.toContain('r3k2r');
    expect(banterPrompt).toContain(bot.name);
    expect(banterPrompt).toContain('Nxc7+');
  });

  it('accepts grounded prose and all Tier 0 MoveNarrator outputs', () => {
    const { facts } = makeForkFacts();

    expect(facts.playedSan).toBe('Nxc7+');
    expect(facts.pvSan).toContain('Nxa8');
    const groundedEn =
      'Nxc7+ leaps from b5 to c7, forking the king on e8 and the rook on a8 before Nxa8.';
    expect(validateCoachOutputAgainstFacts(groundedEn, facts)).toEqual({ valid: true });

    // Check-stripped mention of a real check move (Nxc7 from Nxc7+) is allowed
    const strippedCheck = 'Nxc7 forks the king on e8 and rook on a8.';
    expect(validateCoachOutputAgainstFacts(strippedCheck, facts)).toEqual({ valid: true });

    // Tier 0 narrator outputs in both EN and ES must always pass validation
    expect(validateCoachOutputAgainstFacts(narrateMoveFacts(facts, 'en'), facts)).toEqual({
      valid: true,
    });
    expect(validateCoachOutputAgainstFacts(narrateMoveFacts(facts, 'es'), facts)).toEqual({
      valid: true,
    });
  });

  it('rejects empty, oversized, raw FEN, hallucinated squares (h7), and invented SANs (Qh5+)', () => {
    const { facts } = makeForkFacts();

    expect(validateCoachOutputAgainstFacts('', facts).valid).toBe(false);
    expect(validateCoachOutputAgainstFacts('   ', facts).valid).toBe(false);
    expect(validateCoachOutputAgainstFacts('A'.repeat(361), facts)).toEqual({
      valid: false,
      reason: 'too_long',
    });

    const hallucinatedSquare = validateCoachOutputAgainstFacts(
      'Nxc7+ threatens a mating attack on h7 immediately.',
      facts,
    );
    expect(hallucinatedSquare.valid).toBe(false);
    expect(hallucinatedSquare.reason).toBe('ungrounded_square:h7');

    const inventedSan = validateCoachOutputAgainstFacts(
      'Instead of Nxc7+, you could have tried Qh5+ for a quick attack.',
      facts,
    );
    expect(inventedSan.valid).toBe(false);
    expect(inventedSan.reason).toBe('ungrounded_san:Qh5+');

    const rawFenLeak = validateCoachOutputAgainstFacts(
      'Position r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R favors White.',
      facts,
    );
    expect(rawFenLeak.valid).toBe(false);
    expect(rawFenLeak.reason).toBe('raw_fen_leak');
  });

  it('rejects invented check symbol on a non-check move', () => {
    const { facts } = makePinFacts();
    expect(facts.playedSan).toBe('Bb5');

    const grounded = validateCoachOutputAgainstFacts(
      'Bb5 pins the knight on c6 against the king on e8.',
      facts,
    );
    expect(grounded.valid).toBe(true);

    const fakeCheck = validateCoachOutputAgainstFacts(
      'Bb5+ gives check while pinning c6 to e8.',
      facts,
    );
    expect(fakeCheck.valid).toBe(false);
    expect(fakeCheck.reason).toBe('ungrounded_san:Bb5+');
  });
});

describe('CoachLlmService tiered routing & fallback guarantees', () => {
  it('safely probes unavailable browser AI in Node/Firefox/Safari and falls back to Tier 0', async () => {
    const { facts } = makeForkFacts();
    const tiers = await probeAvailableTiers();
    expect(tiers.find((t) => t.id === 'tier0-deterministic')?.available).toBe(true);
    expect(tiers.find((t) => t.id === 'tier1-browser-ai')?.available).toBe(false);

    const res = await explainMoveWithCoach(facts, 'en');
    expect(res.tierUsed).toBe('tier0-deterministic');
    expect(res.validated).toBe(true);
    expect(res.text).toBe(narrateMoveFacts(facts, 'en'));
  });

  it('accepts valid grounded output from a mock Tier 1 provider', async () => {
    const { facts } = makeForkFacts();
    const mockTier1: CoachLlmProvider = {
      id: 'tier1-browser-ai',
      label: 'Mock Tier 1',
      isAvailable: async () => true,
      generate: async () =>
        'Nxc7+ delivers a clean royal fork from c7, hitting both e8 and a8.',
    };

    const service = new CoachLlmService([mockTier1]);
    const res = await service.explainMoveWithCoach(facts, 'en');

    expect(res.tierUsed).toBe('tier1-browser-ai');
    expect(res.validated).toBe(true);
    expect(res.text).toContain('Nxc7+');
    expect(res.text).toContain('e8');
  });

  it('falls back instantaneously to Tier 0 when Tier 1 hallucinates a square or SAN', async () => {
    const { facts } = makeForkFacts();
    const hallucinatingProvider: CoachLlmProvider = {
      id: 'tier1-browser-ai',
      label: 'Hallucinating Tier 1',
      isAvailable: async () => true,
      generate: async () => 'Play Qh5+ to crush h7 right away!',
    };

    const service = new CoachLlmService([hallucinatingProvider]);
    const res = await service.explainMoveWithCoach(facts, 'es');

    expect(res.tierUsed).toBe('tier0-deterministic');
    expect(res.validated).toBe(true);
    expect(res.text).toBe(narrateMoveFacts(facts, 'es'));
  });

  it('falls back to Tier 0 when a provider exceeds the strict timeout', async () => {
    const { facts } = makeForkFacts();
    const slowProvider: CoachLlmProvider = {
      id: 'tier1-browser-ai',
      label: 'Slow Tier 1',
      isAvailable: async () => true,
      generate: () =>
        new Promise((resolve) => {
          setTimeout(() => resolve('Nxc7+ forks e8 and a8.'), 5000);
        }),
    };

    const service = new CoachLlmService([slowProvider]);
    const startedAt = Date.now();
    const res = await service.explainMoveWithCoach(facts, 'en', { timeoutMs: 30 });
    const elapsed = Date.now() - startedAt;

    expect(res.tierUsed).toBe('tier0-deterministic');
    expect(res.validated).toBe(true);
    expect(elapsed).toBeLessThan(500);
  });

  it('supports registering future Tier 2 WebGPU providers without modifying callers', async () => {
    const { facts } = makeForkFacts();
    const unavailableTier1: CoachLlmProvider = {
      id: 'tier1-browser-ai',
      label: 'Unavailable Tier 1',
      isAvailable: async () => false,
      generate: async () => null,
    };
    const mockTier2: CoachLlmProvider = {
      id: 'tier2-local-webgpu',
      label: 'Mock Local WebGPU',
      isAvailable: async () => true,
      generate: async () => 'Nxc7+ wins material by forking e8 and a8.',
    };

    const service = new CoachLlmService([unavailableTier1]);
    service.registerProvider(mockTier2);

    const tiers = await service.probeAvailableTiers();
    expect(tiers.some((t) => t.id === 'tier2-local-webgpu' && t.available)).toBe(true);

    const res = await service.explainMoveWithCoach(facts, 'en');
    expect(res.tierUsed).toBe('tier2-local-webgpu');
    expect(res.validated).toBe(true);
  });

  it('interacts cleanly with mocked globalThis.LanguageModel and destroys session after prompt', async () => {
    const { facts } = makeForkFacts();
    const destroySpy = vi.fn();
    const promptSpy = vi.fn(async () => 'Nxc7+ forks the king on e8 and rook on a8.');
    const createSpy = vi.fn(async () => ({
      prompt: promptSpy,
      destroy: destroySpy,
    }));

    (globalThis as Record<string, unknown>)['LanguageModel'] = {
      availability: vi.fn(async () => 'available'),
      create: createSpy,
    };

    const provider = new BrowserPromptApiProvider();
    expect(await provider.isAvailable()).toBe(true);

    const service = new CoachLlmService([provider]);
    const res = await service.explainMoveWithCoach(facts, 'en');

    expect(res.tierUsed).toBe('tier1-browser-ai');
    expect(res.text).toBe('Nxc7+ forks the king on e8 and rook on a8.');
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({ temperature: 0.25 }),
    );
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('validates bot banter and falls back to curated lines when ungrounded or offline', async () => {
    const { facts } = makeForkFacts();
    const bot = HISTORICAL_BOTS[0];

    // Default singleton has no browser AI in Node -> curated Tier 0 line
    const fallback = await generateBotBanterWithCoach(bot, null, 'opening', 'en', {
      rng: () => 0,
    });
    expect(fallback.tierUsed).toBe('tier0-deterministic');
    expect(fallback.text).toBe(bot.copy.en.openingLines[0]);

    // Grounded banter with facts accepted
    const goodService = new CoachLlmService([
      {
        id: 'tier1-browser-ai',
        label: 'Good Banter Tier 1',
        isAvailable: async () => true,
        generate: async () => 'Nxc7+ is a sparkling royal fork against e8 and a8!',
      },
    ]);
    const accepted = await goodService.generateBotBanterWithCoach(
      bot,
      facts,
      'brilliant',
      'en',
    );
    expect(accepted.tierUsed).toBe('tier1-browser-ai');
    expect(accepted.text).toContain('Nxc7+');

    // Banter without facts must reject invented coordinates
    const badNoFactsService = new CoachLlmService([
      {
        id: 'tier1-browser-ai',
        label: 'Bad Banter Tier 1',
        isAvailable: async () => true,
        generate: async () => 'Watch out for Qh5+ on f7 right away!',
      },
    ]);
    const rejected = await badNoFactsService.generateBotBanterWithCoach(
      bot,
      null,
      'opening',
      'es',
      { rng: () => 0 },
    );
    expect(rejected.tierUsed).toBe('tier0-deterministic');
    expect(rejected.text).toBe(bot.copy.es.openingLines[0]);
  });
});
