/**
 * Layer B opt-in Apache-2.0 Kokoro-82M q8 ONNX neural TTS provider (`kokoro-82m-q8`).
 *
 * Implements `ExternalTtsProvider` for `WebSpeechEngine.ts`:
 * - Bilingual voice map for EN (`af_heart`, `am_michael`) and ES (`ef_dora`, `em_alex`).
 * - Pluggable `KokoroSynthesizerRunner` (single-threaded WASM or WebGPU; zero COOP/COEP).
 * - Web Audio API playback with instantaneous `stop()` barge-in cancellation.
 * - Returns `false` cleanly whenever disabled, uninstalled, or without a runner so
 *   `WebSpeechEngine` seamlessly falls back to Layer A browser `speechSynthesis`.
 */

import {
  DEFAULT_IDLE_UNLOAD_MS,
  getInstalledModelBinary,
  getModelInstallState,
  isModelKnownInstalled,
  markModelActivity,
  registerIdleUnloader,
  subscribeLocalModelChanges,
  type LocalModelPackId,
} from '../ai/LocalModelManager';
import type { Locale } from '../storage/types';
import {
  DEFAULT_VOICE_RATE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  type ExternalTtsProvider,
} from './WebSpeechEngine';

export const KOKORO_MODEL_ID: LocalModelPackId = 'kokoro-82m-q8';
export const KOKORO_DEFAULT_SAMPLE_RATE = 24_000;

export type KokoroVoiceId = 'af_heart' | 'am_michael' | 'ef_dora' | 'em_alex';

export interface KokoroVoiceDescriptor {
  id: KokoroVoiceId;
  locale: Locale;
  label: string;
  gender: 'female' | 'male';
}

export const KOKORO_VOICES: Record<Locale, readonly KokoroVoiceDescriptor[]> = {
  en: [
    { id: 'af_heart', locale: 'en', label: 'Heart (English)', gender: 'female' },
    { id: 'am_michael', locale: 'en', label: 'Michael (English)', gender: 'male' },
  ],
  es: [
    { id: 'ef_dora', locale: 'es', label: 'Dora (Español)', gender: 'female' },
    { id: 'em_alex', locale: 'es', label: 'Alex (Español)', gender: 'male' },
  ],
} as const;

export interface KokoroSynthesizedAudio {
  /** Mono PCM Float32 samples normalized in [-1, 1]. */
  samples: Float32Array;
  /** Sample rate in Hz (Kokoro-82M native output is 24000 Hz). */
  sampleRate: number;
}

export interface KokoroSynthesizeParams {
  text: string;
  locale: Locale;
  voiceId: KokoroVoiceId;
  speed: number;
  signal?: AbortSignal;
}

export interface KokoroSynthesizerRunner {
  id: string;
  /** Lazily loads the stored Kokoro-82M q8 ONNX bytes. */
  load?(modelBytes: ArrayBuffer): Promise<void>;
  /** Synthesizes text to raw mono PCM audio. */
  synthesize(params: KokoroSynthesizeParams): Promise<KokoroSynthesizedAudio | null>;
  /** Releases ONNX inference session memory on idle unload or disable. */
  dispose?(): void | Promise<void>;
}

export type KokoroAudioPlaybackFn = (
  audio: KokoroSynthesizedAudio,
  signal: AbortSignal,
) => Promise<boolean>;

export interface KokoroTtsProviderOptions {
  idleUnloadMs?: number;
  playAudio?: KokoroAudioPlaybackFn;
}

function clampSpeed(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_VOICE_RATE;
  return Math.max(VOICE_RATE_MIN, Math.min(VOICE_RATE_MAX, rate));
}

export class KokoroTtsProvider implements ExternalTtsProvider {
  readonly id = KOKORO_MODEL_ID;
  readonly label = 'Kokoro-82M Neural Voice';

  private enabled = false;
  private installedCache = isModelKnownInstalled(KOKORO_MODEL_ID);
  private runner: KokoroSynthesizerRunner | null = null;
  private runnerLoaded = false;
  private selectedVoices: Record<Locale, KokoroVoiceId> = {
    en: 'af_heart',
    es: 'ef_dora',
  };

  private audioCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeController: AbortController | null = null;
  private activePlaybackResolve: ((completed: boolean) => void) | null = null;
  private speakSeq = 0;

  private readonly customPlayAudio: KokoroAudioPlaybackFn | null;
  private unregisterIdle: (() => void) | null = null;
  private unsubscribeModelChanges: (() => void) | null = null;

  constructor(options: KokoroTtsProviderOptions = {}) {
    this.customPlayAudio = options.playAudio ?? null;

    this.unregisterIdle = registerIdleUnloader(
      KOKORO_MODEL_ID,
      () => this.unload(),
      options.idleUnloadMs ?? DEFAULT_IDLE_UNLOAD_MS,
    );

    this.unsubscribeModelChanges = subscribeLocalModelChanges(() => {
      this.installedCache = isModelKnownInstalled(KOKORO_MODEL_ID);
      if (!this.installedCache) {
        this.stop();
        this.runnerLoaded = false;
      }
    });
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(value: boolean): void {
    this.enabled = Boolean(value);
    if (!this.enabled) {
      this.stop();
      void this.unload();
    }
  }

  registerRunner(runner: KokoroSynthesizerRunner | null): void {
    if (this.runner && this.runner !== runner) {
      this.stop();
      void this.unload();
    }
    this.runner = runner;
    this.runnerLoaded = false;
  }

  getRunner(): KokoroSynthesizerRunner | null {
    return this.runner;
  }

  getVoice(locale: Locale): KokoroVoiceId {
    return this.selectedVoices[locale];
  }

  setVoice(locale: Locale, voiceId: KokoroVoiceId): void {
    const allowed = KOKORO_VOICES[locale];
    if (allowed.some((v) => v.id === voiceId)) {
      this.selectedVoices[locale] = voiceId;
    }
  }

  /**
   * Synchronizes cached installation status with IndexedDB `mlAssets` storage.
   */
  async refreshInstallState(): Promise<boolean> {
    try {
      const state = await getModelInstallState(KOKORO_MODEL_ID);
      this.installedCache = state.installed;
      return state.installed;
    } catch {
      this.installedCache = false;
      return false;
    }
  }

  /**
   * Synchronous readiness check required by `ExternalTtsProvider`.
   * Returns true only when enabled, a runner is attached, and the pack is installed.
   */
  isReady(): boolean {
    return (
      this.enabled &&
      this.runner !== null &&
      (this.installedCache || isModelKnownInstalled(KOKORO_MODEL_ID))
    );
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {
        // Ignore resume failure if outside user gesture
      });
    }
    return this.audioCtx;
  }

  private settleActivePlayback(completed: boolean): void {
    const source = this.activeSource;
    this.activeSource = null;
    if (source) {
      try {
        source.onended = null;
        source.stop();
      } catch {
        // Ignore already-stopped source errors.
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    }

    const resolve = this.activePlaybackResolve;
    this.activePlaybackResolve = null;
    if (resolve) {
      resolve(completed);
    }
  }

  /**
   * Immediately aborts in-flight synthesis and stops active Web Audio playback (barge-in).
   */
  stop(): void {
    this.speakSeq += 1;
    if (this.activeController) {
      try {
        this.activeController.abort();
      } catch {
        // Ignore abort errors.
      }
      this.activeController = null;
    }
    this.settleActivePlayback(false);
  }

  private async ensureRunnerLoaded(): Promise<boolean> {
    if (!this.runner) return false;
    if (this.runnerLoaded) return true;

    const bytes = await getInstalledModelBinary(KOKORO_MODEL_ID);
    if (!bytes || bytes.byteLength <= 0) {
      this.installedCache = false;
      return false;
    }

    if (typeof this.runner.load === 'function') {
      await this.runner.load(bytes);
    }
    this.runnerLoaded = true;
    return true;
  }

  private playViaWebAudio(
    audio: KokoroSynthesizedAudio,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    if (!audio.samples || audio.samples.length === 0) {
      return Promise.resolve(false);
    }

    if (this.customPlayAudio) {
      return this.customPlayAudio(audio, signal);
    }

    const ctx = this.ensureAudioContext();
    if (!ctx) {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      try {
        const sampleRate =
          Number.isFinite(audio.sampleRate) && audio.sampleRate >= 8000
            ? audio.sampleRate
            : KOKORO_DEFAULT_SAMPLE_RATE;

        const buffer = ctx.createBuffer(1, audio.samples.length, sampleRate);
        const channel = buffer.getChannelData(0);
        channel.set(audio.samples);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        this.activeSource = source;
        this.activePlaybackResolve = resolve;

        const onAbort = () => {
          this.settleActivePlayback(false);
        };
        signal.addEventListener('abort', onAbort, { once: true });

        source.onended = () => {
          signal.removeEventListener('abort', onAbort);
          if (this.activeSource === source) {
            this.activeSource = null;
            const done = this.activePlaybackResolve;
            this.activePlaybackResolve = null;
            try {
              source.disconnect();
            } catch {
              // Ignore disconnect errors.
            }
            done?.(true);
          }
        };

        source.start(0);
      } catch {
        this.settleActivePlayback(false);
        resolve(false);
      }
    });
  }

  /**
   * Synthesizes and plays `text` via Kokoro-82M.
   * Returns `false` cleanly if disabled, uninstalled, interrupted, or unavailable so
   * `WebSpeechEngine` automatically falls back to browser `speechSynthesis`.
   */
  async speak(text: string, locale: Locale, rate: number): Promise<boolean> {
    const cleaned = text.trim();
    if (!cleaned) return false;
    if (!this.enabled || !this.runner) return false;

    const installed = await this.refreshInstallState();
    if (!installed) return false;

    // Barge-in: cancel any active synthesis or playback before starting the new utterance.
    this.stop();
    const seq = ++this.speakSeq;
    const controller = new AbortController();
    this.activeController = controller;

    try {
      const loaded = await this.ensureRunnerLoaded();
      if (!loaded || seq !== this.speakSeq || controller.signal.aborted) {
        return false;
      }

      markModelActivity(KOKORO_MODEL_ID);

      const voiceId = this.selectedVoices[locale] ?? KOKORO_VOICES[locale][0].id;
      const synthesized = await this.runner.synthesize({
        text: cleaned,
        locale,
        voiceId,
        speed: clampSpeed(rate),
        signal: controller.signal,
      });

      if (
        !synthesized ||
        synthesized.samples.length === 0 ||
        seq !== this.speakSeq ||
        controller.signal.aborted
      ) {
        return false;
      }

      markModelActivity(KOKORO_MODEL_ID);
      const completed = await this.playViaWebAudio(synthesized, controller.signal);
      return seq === this.speakSeq && completed;
    } catch {
      return false;
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  /**
   * Releases loaded Kokoro ONNX session memory without uninstalling the local pack.
   */
  async unload(): Promise<void> {
    this.stop();
    this.runnerLoaded = false;
    if (this.runner && typeof this.runner.dispose === 'function') {
      try {
        await this.runner.dispose();
      } catch {
        // Ignore teardown errors during idle unload.
      }
    }
  }

  dispose(): void {
    this.stop();
    this.unregisterIdle?.();
    this.unregisterIdle = null;
    this.unsubscribeModelChanges?.();
    this.unsubscribeModelChanges = null;
    void this.unload();
    if (this.audioCtx && typeof this.audioCtx.close === 'function') {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}

export const kokoroTtsProvider = new KokoroTtsProvider();
