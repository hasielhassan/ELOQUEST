import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CoachLlmService,
  buildMoveCoachPrompt,
} from '../ai/CoachLlmService';
import {
  LOCAL_MODEL_CATALOG,
  clearLocalModelManagerStateForTests,
  detectDeviceAiCapabilities,
  getInstalledModelBinary,
  getInstalledModelIds,
  getModelDescriptor,
  getModelInstallState,
  installLocalModelFromFile,
  installLocalModelFromUrl,
  isModelCompatibleWithDevice,
  markModelActivity,
  registerIdleUnloader,
  uninstallLocalModel,
  type DeviceAiCapabilities,
} from '../ai/LocalModelManager';
import {
  WebGpuLlmProvider,
  webGpuLlmProvider,
  type LocalWebGpuLlmRunner,
} from '../ai/WebGpuLlmProvider';
import {
  WorkersAiCoachProvider,
  buildEdgeGameSummaryPayload,
  encodeEdgeGameSummaryPrompt,
  requestEdgeGameSummary,
  workersAiCoachProvider,
} from '../ai/WorkersAiCoachProvider';
import {
  KOKORO_MODEL_ID,
  KOKORO_VOICES,
  KokoroTtsProvider,
  kokoroTtsProvider,
  type KokoroSynthesizerRunner,
} from '../audio/KokoroTtsProvider';
import { WebSpeechEngine } from '../audio/WebSpeechEngine';
import { createEmptyQualityCounts } from '../chess/MoveClassifier';
import { selectBotPersonalityMove } from '../engine/BotPersonalityEngine';
import {
  MAIA2_MAX_ELO,
  MAIA2_MIN_ELO,
  MAIA2_MODEL_ID,
  MaiaPriorProvider,
  computeEloBucketedHumanPriors,
  maiaPriorProvider,
  registerMaiaOnnxRunner,
  type MaiaOnnxExecutionConfig,
  type MaiaOnnxRunner,
} from '../engine/MaiaPriorProvider';
import { extractMoveFacts } from '../training/ChessFactExtractor';
import type { GameReviewSummary } from '../training/CoachAdvisor';
import { HISTORICAL_BOTS } from '../../data/bots/historicalBots';

function makeCapabilities(
  overrides: Partial<DeviceAiCapabilities> = {},
): DeviceAiCapabilities {
  return {
    hasWebGpu: true,
    webGpuAdapterAvailable: true,
    deviceMemoryGb: 8,
    isMobileSafari: false,
    isMobile: false,
    storageQuotaBytes: 4 * 1024 * 1024 * 1024,
    storageUsageBytes: 10 * 1024 * 1024,
    storageAvailableBytes: 4 * 1024 * 1024 * 1024 - 10 * 1024 * 1024,
    hasCacheApi: false,
    ...overrides,
  };
}

function makeFakeModelBlob(sizeBytes = 64, seed = 7): Blob {
  const bytes = new Uint8Array(sizeBytes);
  for (let i = 0; i < sizeBytes; i++) {
    bytes[i] = (i + seed) % 256;
  }
  return new Blob([bytes], { type: 'application/octet-stream' });
}

function makeSampleReviewSummary(): GameReviewSummary {
  const counts = createEmptyQualityCounts();
  counts.brilliant = 1;
  counts.best = 12;
  counts.mistake = 2;
  counts.blunder = 1;
  return {
    opening: {
      eco: 'C50',
      name: 'Italian Game',
      nameEs: 'Apertura Italiana',
      matchedPlies: 6,
    },
    caps: {
      whiteAccuracy: 84.5,
      blackAccuracy: 76.2,
      overallAccuracy: 80.4,
      counts,
      whiteCounts: counts,
      blackCounts: createEmptyQualityCounts(),
    },
    turningPoints: [14, 29, 41],
    totalPlies: 58,
    playerColor: 'w',
  };
}

function makeForkMoveFacts() {
  const fenBefore = 'r3k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R3K2R w KQkq - 0 12';
  const chess = new Chess(fenBefore);
  const mv = chess.move({ from: 'b5', to: 'c7' });
  if (!mv) throw new Error('Expected legal test move b5c7');
  return extractMoveFacts({
    fenBefore,
    fenAfter: chess.fen(),
    playedUci: 'b5c7',
    playedSan: mv.san,
    bestUci: 'b5c7',
    bestSan: mv.san,
    pvUci: ['b5c7', 'e8d7', 'c7a8'],
    evalBeforeCp: 500,
    evalAfterCp: 500,
    quality: 'best',
  });
}

beforeEach(async () => {
  await clearLocalModelManagerStateForTests();
  maiaPriorProvider.setEnabled(false);
  registerMaiaOnnxRunner(null);
  webGpuLlmProvider.setEnabled(false);
  webGpuLlmProvider.registerRunner(null);
  kokoroTtsProvider.setEnabled(false);
  kokoroTtsProvider.registerRunner(null);
  workersAiCoachProvider.setEnabled(false);
  workersAiCoachProvider.setAuthenticated(false);
  workersAiCoachProvider.resetQuotaState();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('LocalModelManager catalog compliance & device gating', () => {
  it('enforces GPL-3.0-compatible MIT/Apache-2.0 licenses only (zero AGPL or Gemma 3)', () => {
    const ids = LOCAL_MODEL_CATALOG.map((m) => m.id);
    expect(ids).toEqual([
      'maia-2-int8',
      'qwen3-0.6b-q4',
      'smollm2-360m-q4',
      'kokoro-82m-q8',
    ]);

    for (const model of LOCAL_MODEL_CATALOG) {
      expect(['MIT', 'Apache-2.0']).toContain(model.license);
      expect(model.gpl3Compatible).toBe(true);
      expect(model.id.toLowerCase()).not.toContain('maia-3');
      expect(model.id.toLowerCase()).not.toContain('gemma');
      expect(model.name.toLowerCase()).not.toContain('maia-3');
      expect(model.name.toLowerCase()).not.toContain('gemma');
      expect(model.description.en.length).toBeGreaterThan(10);
      expect(model.description.es.length).toBeGreaterThan(10);
      expect(model.description.en).not.toContain('—');
      expect(model.description.es).not.toContain('—');
    }

    expect(getModelDescriptor('maia-2-int8')?.license).toBe('MIT');
    expect(getModelDescriptor('maia-2-int8')?.approximateSizeMb).toBe(23);
    expect(getModelDescriptor('qwen3-0.6b-q4')?.license).toBe('Apache-2.0');
    expect(getModelDescriptor('qwen3-0.6b-q4')?.approximateSizeMb).toBe(400);
    expect(getModelDescriptor('smollm2-360m-q4')?.license).toBe('Apache-2.0');
    expect(getModelDescriptor('smollm2-360m-q4')?.approximateSizeMb).toBe(230);
    expect(getModelDescriptor('kokoro-82m-q8')?.license).toBe('Apache-2.0');
    expect(getModelDescriptor('kokoro-82m-q8')?.approximateSizeMb).toBe(80);
  });

  it('safely detects capabilities in Node/Vitest and gates Mobile Safari OOM, missing WebGPU, and low RAM', async () => {
    const nodeCaps = await detectDeviceAiCapabilities();
    expect(typeof nodeCaps.hasWebGpu).toBe('boolean');
    expect(typeof nodeCaps.isMobileSafari).toBe('boolean');

    const iosSafariCaps = await detectDeviceAiCapabilities({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      hasGpu: true,
      deviceMemory: null,
    });
    expect(iosSafariCaps.isMobileSafari).toBe(true);
    expect(iosSafariCaps.isMobile).toBe(true);

    const qwen = getModelDescriptor('qwen3-0.6b-q4')!;
    const smol = getModelDescriptor('smollm2-360m-q4')!;
    const kokoro = getModelDescriptor('kokoro-82m-q8')!;
    const maia = getModelDescriptor('maia-2-int8')!;

    expect(isModelCompatibleWithDevice(qwen, iosSafariCaps)).toEqual({
      compatible: false,
      reason: 'mobile_safari_oom',
    });
    expect(isModelCompatibleWithDevice(smol, iosSafariCaps)).toEqual({
      compatible: false,
      reason: 'mobile_safari_oom',
    });
    expect(isModelCompatibleWithDevice(kokoro, iosSafariCaps)).toEqual({
      compatible: false,
      reason: 'mobile_safari_oom',
    });
    expect(isModelCompatibleWithDevice(maia, iosSafariCaps)).toEqual({
      compatible: true,
    });

    const noGpuDesktop = makeCapabilities({ hasWebGpu: false, deviceMemoryGb: 8 });
    expect(isModelCompatibleWithDevice(qwen, noGpuDesktop)).toEqual({
      compatible: false,
      reason: 'no_webgpu',
    });
    expect(isModelCompatibleWithDevice(maia, noGpuDesktop)).toEqual({
      compatible: true,
    });
    expect(isModelCompatibleWithDevice(kokoro, noGpuDesktop)).toEqual({
      compatible: true,
    });

    const lowRamDesktop = makeCapabilities({ hasWebGpu: true, deviceMemoryGb: 2 });
    expect(isModelCompatibleWithDevice(qwen, lowRamDesktop)).toEqual({
      compatible: false,
      reason: 'low_memory',
    });
    expect(isModelCompatibleWithDevice(smol, lowRamDesktop)).toEqual({
      compatible: false,
      reason: 'low_memory',
    });
    expect(isModelCompatibleWithDevice(maia, lowRamDesktop)).toEqual({
      compatible: true,
    });

    const strongDesktop = makeCapabilities({ hasWebGpu: true, deviceMemoryGb: 8 });
    for (const pack of LOCAL_MODEL_CATALOG) {
      expect(isModelCompatibleWithDevice(pack, strongDesktop)).toEqual({
        compatible: true,
      });
    }
  });
});

describe('LocalModelManager install/list/uninstall & idle auto-unload lifecycle', () => {
  it('installs from local File/Blob, persists binary in IDB fallback, lists, and uninstalls cleanly', async () => {
    expect(await getInstalledModelIds()).toEqual([]);
    const initialState = await getModelInstallState('maia-2-int8');
    expect(initialState.installed).toBe(false);
    expect(initialState.status).toBe('not_installed');

    const progressEvents: number[] = [];
    const blob = makeFakeModelBlob(128, 42);
    const record = await installLocalModelFromFile('maia-2-int8', blob, (p) => {
      progressEvents.push(p);
    });

    expect(record.id).toBe('maia-2-int8');
    expect(record.license).toBe('MIT');
    expect(record.sizeBytes).toBe(128);
    expect(record.source).toBe('file');
    expect(progressEvents.at(-1)).toBe(1);

    expect(await getInstalledModelIds()).toEqual(['maia-2-int8']);
    const installedState = await getModelInstallState('maia-2-int8');
    expect(installedState.installed).toBe(true);
    expect(installedState.status).toBe('installed');

    const storedBytes = await getInstalledModelBinary('maia-2-int8');
    expect(storedBytes?.byteLength).toBe(128);
    expect(new Uint8Array(storedBytes!)[0]).toBe(42);

    const unloadSpy = vi.fn();
    const unregister = registerIdleUnloader('maia-2-int8', unloadSpy, 60_000);
    await uninstallLocalModel('maia-2-int8');
    unregister();

    expect(unloadSpy).toHaveBeenCalledTimes(1);
    expect(await getInstalledModelIds()).toEqual([]);
    expect((await getModelInstallState('maia-2-int8')).installed).toBe(false);
    expect(await getInstalledModelBinary('maia-2-int8')).toBeNull();
  });

  it('installs from HTTPS URL with progress & AbortSignal and rejects unsafe schemes', async () => {
    await expect(
      installLocalModelFromUrl('kokoro-82m-q8', 'javascript:alert(1)'),
    ).rejects.toThrow();

    const chunkA = new Uint8Array([1, 2, 3, 4]);
    const chunkB = new Uint8Array([5, 6, 7, 8]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunkA);
        controller.enqueue(chunkB);
        controller.close();
      },
    });

    const mockFetch = vi.fn(async () => {
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': '8',
        },
      });
    }) as unknown as typeof fetch;

    const progressValues: number[] = [];
    const record = await installLocalModelFromUrl(
      'kokoro-82m-q8',
      'https://models.example.com/kokoro-82m-q8.onnx',
      {
        fetcher: mockFetch,
        onProgress: (p) => progressValues.push(p),
      },
    );

    expect(record.sizeBytes).toBe(8);
    expect(record.source).toBe('url');
    expect(progressValues.at(-1)).toBe(1);
    expect(await getInstalledModelIds()).toContain('kokoro-82m-q8');

    const abortController = new AbortController();
    abortController.abort();
    await expect(
      installLocalModelFromUrl(
        'smollm2-360m-q4',
        'https://models.example.com/smollm2.bin',
        { signal: abortController.signal, fetcher: mockFetch },
      ),
    ).rejects.toThrow();
  });

  it('fires registered idle unloaders after inactivity window', () => {
    vi.useFakeTimers();
    const unloadFn = vi.fn();
    const unregister = registerIdleUnloader('qwen3-0.6b-q4', unloadFn, 5000);

    markModelActivity('qwen3-0.6b-q4');
    vi.advanceTimersByTime(3000);
    expect(unloadFn).not.toHaveBeenCalled();

    // Refresh activity resets timer
    markModelActivity('qwen3-0.6b-q4');
    vi.advanceTimersByTime(3000);
    expect(unloadFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2100);
    expect(unloadFn).toHaveBeenCalledTimes(1);
    unregister();
  });
});

describe('MaiaPriorProvider Elo gating & BotPersonalityEngine blending', () => {
  const startFen = new Chess().fen();
  const startLegalUcis = new Chess()
    .moves({ verbose: true })
    .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`);

  it('returns null when disabled, uninstalled, or outside 1000..2000 Elo', async () => {
    expect(MAIA2_MIN_ELO).toBe(1000);
    expect(MAIA2_MAX_ELO).toBe(2000);

    // Disabled & uninstalled
    expect(await maiaPriorProvider.isReady()).toBe(false);
    expect(
      await maiaPriorProvider.getMovePriors(startFen, startLegalUcis, 1500),
    ).toBeNull();

    // Enabled but still uninstalled
    maiaPriorProvider.setEnabled(true);
    expect(await maiaPriorProvider.isReady()).toBe(false);
    expect(
      await maiaPriorProvider.getMovePriors(startFen, startLegalUcis, 1500),
    ).toBeNull();

    // Installed & enabled
    await installLocalModelFromFile(MAIA2_MODEL_ID, makeFakeModelBlob(64));
    expect(await maiaPriorProvider.isReady()).toBe(true);

    // Elo below 1000 or above 2000 -> null (falls back to DIY MultiPV)
    expect(
      await maiaPriorProvider.getMovePriors(startFen, startLegalUcis, 999),
    ).toBeNull();
    expect(
      await maiaPriorProvider.getMovePriors(startFen, startLegalUcis, 2001),
    ).toBeNull();

    // Within 1000..2000 -> deterministic Elo-bucketed human priors summing to 1
    const priors = await maiaPriorProvider.getMovePriors(
      startFen,
      startLegalUcis,
      1450,
    );
    expect(priors).not.toBeNull();
    const totalProb = Object.values(priors!).reduce((a, b) => a + b, 0);
    expect(totalProb).toBeCloseTo(1, 5);
    expect(priors!['e2e4']).toBeGreaterThan(priors!['a2a3']);
  });

  it('loads pluggable MaiaOnnxRunner with numThreads=1 and blends priors into selectBotPersonalityMove', async () => {
    await installLocalModelFromFile(MAIA2_MODEL_ID, makeFakeModelBlob(96));

    let capturedConfig: MaiaOnnxExecutionConfig | null = null;
    const disposeSpy = vi.fn();
    const mockRunner: MaiaOnnxRunner = {
      id: 'mock-maia-onnx',
      async load(_bytes, config) {
        capturedConfig = config;
      },
      async predict(_fen, _legalUcis, _targetElo) {
        return {
          c2c4: 0.9,
          d2d4: 0.05,
          e2e4: 0.05,
          z9z9: 0.5, // illegal move must be stripped
        };
      },
      dispose: disposeSpy,
    };

    const provider = new MaiaPriorProvider();
    provider.setEnabled(true);
    provider.registerRunner(mockRunner);

    const priors = await provider.getMovePriors(startFen, startLegalUcis, 1500);
    expect(capturedConfig).not.toBeNull();
    expect(capturedConfig!.numThreads).toBe(1);
    expect(['wasm', 'webgpu']).toContain(capturedConfig!.executionProvider);
    expect(priors).not.toBeNull();
    expect(priors!['z9z9']).toBeUndefined();
    expect(priors!['c2c4']).toBeCloseTo(0.9, 5);

    // Integrate with BotPersonalityEngine beyond opening book (>12 plies)
    const midgameFen =
      'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 8';
    const midgameBot = {
      ...HISTORICAL_BOTS[0],
      estimatedElo: 1500,
    };

    const selection = await selectBotPersonalityMove(midgameFen, midgameBot, {
      uciHistory: new Array(16).fill('e2e4'),
      externalPrior: provider.getMovePriors,
      evaluateCandidates: async () => [
        { uci: 'c1g5', cp: 30 },
        { uci: 'h2h3', cp: 28 },
      ],
      rng: () => 0.5,
    });

    expect(selection.source).toBe('engine');
    expect(['c1g5', 'h2h3']).toContain(selection.uci);

    await provider.unload();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    provider.dispose();
  });

  it('produces valid normalized probabilities from computeEloBucketedHumanPriors', () => {
    expect(computeEloBucketedHumanPriors(startFen, startLegalUcis, 800)).toBeNull();
    const p1200 = computeEloBucketedHumanPriors(startFen, startLegalUcis, 1200);
    const p1900 = computeEloBucketedHumanPriors(startFen, startLegalUcis, 1900);
    expect(p1200).not.toBeNull();
    expect(p1900).not.toBeNull();
    // Higher Elo concentrates more strongly on central/developing moves vs rim pawns
    const ratio1200 = p1200!['e2e4'] / p1200!['a2a4'];
    const ratio1900 = p1900!['e2e4'] / p1900!['a2a4'];
    expect(ratio1900).toBeGreaterThan(ratio1200);
  });
});

describe('WebGpuLlmProvider & KokoroTtsProvider graceful fallback', () => {
  it('gates WebGpuLlmProvider on desktop WebGPU + >=4GB RAM + install + opt-in and falls back to Tier 0', async () => {
    const facts = makeForkMoveFacts();
    const coachService = new CoachLlmService([webGpuLlmProvider]);

    // Uninstalled & disabled -> CoachLlmService falls back seamlessly to Tier 0
    expect(await webGpuLlmProvider.isAvailable()).toBe(false);
    expect(
      await webGpuLlmProvider.generate(buildMoveCoachPrompt(facts, 'en'), {
        locale: 'en',
      }),
    ).toBeNull();
    const fallbackRes = await coachService.explainMoveWithCoach(facts, 'en');
    expect(fallbackRes.tierUsed).toBe('tier0-deterministic');

    // Mobile Safari must remain blocked even when installed & enabled
    await installLocalModelFromFile('qwen3-0.6b-q4', makeFakeModelBlob(128));
    const mobileProvider = new WebGpuLlmProvider({
      detectCapabilities: async () =>
        makeCapabilities({ isMobileSafari: true, isMobile: true, hasWebGpu: true }),
    });
    mobileProvider.setEnabled(true);
    expect(await mobileProvider.isAvailable()).toBe(false);
    mobileProvider.dispose();

    // Low RAM (< 4 GB) blocked
    const lowRamProvider = new WebGpuLlmProvider({
      detectCapabilities: async () =>
        makeCapabilities({ hasWebGpu: true, deviceMemoryGb: 2 }),
    });
    lowRamProvider.setEnabled(true);
    expect(await lowRamProvider.isAvailable()).toBe(false);
    lowRamProvider.dispose();

    // Desktop WebGPU >= 4 GB + installed + enabled + runner -> runs Tier 2 and passes validator
    const unloadSpy = vi.fn();
    const mockLlmRunner: LocalWebGpuLlmRunner = {
      id: 'mock-webgpu-qwen',
      async load() {},
      async generate() {
        return 'Nxc7+ forks the king on e8 and the rook on a8 before Nxa8.';
      },
      unload: unloadSpy,
    };

    const desktopProvider = new WebGpuLlmProvider({
      detectCapabilities: async () =>
        makeCapabilities({ hasWebGpu: true, deviceMemoryGb: 8 }),
    });
    desktopProvider.setEnabled(true);
    desktopProvider.registerRunner(mockLlmRunner);

    expect(await desktopProvider.isAvailable()).toBe(true);

    const activeService = new CoachLlmService([desktopProvider]);
    const res = await activeService.explainMoveWithCoach(facts, 'en');
    expect(res.tierUsed).toBe('tier2-local-webgpu');
    expect(res.text).toContain('Nxc7+');

    await desktopProvider.unload();
    expect(unloadSpy).toHaveBeenCalledTimes(1);
    desktopProvider.dispose();
  });

  it('exposes EN/ES Kokoro voices, falls back cleanly when uninstalled, and supports barge-in stop()', async () => {
    expect(KOKORO_VOICES.en.map((v) => v.id)).toEqual(['af_heart', 'am_michael']);
    expect(KOKORO_VOICES.es.map((v) => v.id)).toEqual(['ef_dora', 'em_alex']);

    // Uninstalled -> isReady() is false and speak() returns false without throwing
    expect(kokoroTtsProvider.isReady()).toBe(false);
    expect(await kokoroTtsProvider.speak('Knight to f3', 'en', 1.0)).toBe(false);

    // WebSpeechEngine gracefully skips non-ready external provider
    const speechEngine = new WebSpeechEngine();
    speechEngine.setVerbosity('moves');
    speechEngine.registerExternalProvider(kokoroTtsProvider);
    expect(speechEngine.getActiveEngineLabel()).toBe('Unavailable');

    // Installed + enabled + runner -> speaks with selected voice and supports stop() barge-in
    await installLocalModelFromFile(KOKORO_MODEL_ID, makeFakeModelBlob(64));

    let capturedVoice: string | null = null;
    let playbackAborted = false;
    const mockSynth: KokoroSynthesizerRunner = {
      id: 'mock-kokoro',
      async load() {},
      async synthesize(params) {
        capturedVoice = params.voiceId;
        return { samples: new Float32Array([0.1, -0.1, 0.2]), sampleRate: 24_000 };
      },
    };

    const tts = new KokoroTtsProvider({
      playAudio: async (_audio, signal) => {
        if (signal.aborted) return false;
        return new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(true), 20);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              playbackAborted = true;
              resolve(false);
            },
            { once: true },
          );
        });
      },
    });
    tts.setEnabled(true);
    tts.setVoice('es', 'em_alex');
    tts.registerRunner(mockSynth);
    await tts.refreshInstallState();

    expect(tts.isReady()).toBe(true);
    const spoken = await tts.speak('Caballo a f3', 'es', 1.1);
    expect(spoken).toBe(true);
    expect(capturedVoice).toBe('em_alex');

    // Verify barge-in stop() aborts active playback cleanly
    const pendingSpeak = tts.speak('Torre a e1', 'es', 1.0);
    await new Promise((r) => setTimeout(r, 5));
    tts.stop();
    expect(await pendingSpeak).toBe(false);
    expect(playbackAborted).toBe(true);

    tts.dispose();
    speechEngine.dispose();
  });
});

describe('WorkersAiCoachProvider strictly capped post-game summaries', () => {
  it('sends ONLY structured GameReviewSummary facts (never raw FEN) and refuses per-move prompts', async () => {
    const review = makeSampleReviewSummary();
    const payload = buildEdgeGameSummaryPayload(review, 'en', 'win');
    expect(payload).toEqual({
      openingName: 'Italian Game',
      whiteAccuracy: 84.5,
      blackAccuracy: 76.2,
      blunders: 1,
      mistakes: 2,
      brilliants: 1,
      turningPoints: [14, 29, 41],
      result: 'win',
      locale: 'en',
    });

    // Strips accidental raw FEN if passed in openingName
    const fenSanitized = buildEdgeGameSummaryPayload(
      {
        ...payload,
        openingName: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      },
      'en',
    );
    expect(fenSanitized.openingName).toBeNull();

    const fetchSpy = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          available: true,
          summary: 'Strong Italian Game accuracy with one decisive turning point on ply 29.',
          remainingToday: 2,
          model: '@cf/meta/llama-3.2-3b-instruct',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const provider = new WorkersAiCoachProvider({ fetcher: fetchSpy });
    provider.setEnabled(true);
    provider.setAuthenticated(true);
    expect(await provider.isAvailable()).toBe(true);

    // Per-move MoveFacts prompt MUST be rejected with zero network calls!
    const movePrompt = buildMoveCoachPrompt(makeForkMoveFacts(), 'en');
    expect(await provider.generate(movePrompt, { locale: 'en' })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Encoded post-game summary prompt works and decrements tracked quota
    const encodedPrompt = encodeEdgeGameSummaryPrompt(review, 'en', 'win');
    const generated = await provider.generate(encodedPrompt, { locale: 'en' });
    expect(generated).toContain('Italian Game');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(provider.getQuotaState().remainingToday).toBe(2);
  });

  it('handles HTTP 429 quota exhaustion and available:false gracefully without throwing', async () => {
    const review = makeSampleReviewSummary();

    // 1. HTTP 429 quota exceeded
    const rateLimitedFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          available: false,
          reason: 'quota_exceeded',
          remainingToday: 0,
        }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const first = await requestEdgeGameSummary(review, 'es', undefined, {
      fetcher: rateLimitedFetch,
    });
    expect(first).toEqual({
      available: false,
      summary: null,
      remainingToday: 0,
      reason: 'quota_exceeded',
    });
    expect(workersAiCoachProvider.getQuotaState().exhausted).toBe(true);

    // Subsequent call on same UTC day short-circuits without hitting network again
    const second = await requestEdgeGameSummary(review, 'es', undefined, {
      fetcher: rateLimitedFetch,
    });
    expect(second.available).toBe(false);
    expect(second.reason).toBe('quota_exceeded');
    expect(rateLimitedFetch).toHaveBeenCalledTimes(1);

    // 2. HTTP 200 with { available: false, reason: 'ai_binding_not_configured' }
    workersAiCoachProvider.resetQuotaState();
    const unconfiguredFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          available: false,
          reason: 'ai_binding_not_configured',
          remainingToday: 0,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const unconfigured = await requestEdgeGameSummary(review, 'en', undefined, {
      fetcher: unconfiguredFetch,
    });
    expect(unconfigured).toEqual({
      available: false,
      summary: null,
      remainingToday: 0,
      reason: 'ai_binding_not_configured',
    });
    expect(workersAiCoachProvider.getQuotaState().serverUnavailable).toBe(true);

    // 3. Network failure never throws
    workersAiCoachProvider.resetQuotaState();
    const failingFetch = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const offlineRes = await requestEdgeGameSummary(review, 'en', undefined, {
      fetcher: failingFetch,
    });
    expect(offlineRes.available).toBe(false);
    expect(offlineRes.summary).toBeNull();
    expect(offlineRes.reason).toBe('network_error');
  });
});
