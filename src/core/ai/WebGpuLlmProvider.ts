/**
 * Tier 2 opt-in local WebGPU mini-LLM provider (`tier2-local-webgpu`) for Coach Nova
 * and bot banter prose polish.
 *
 * Supported Apache-2.0 packs:
 * - `qwen3-0.6b-q4` (~400 MB)
 * - `smollm2-360m-q4` (~230 MB)
 *
 * Invariants:
 * - Strictly gated to desktop WebGPU devices with >= 4 GB RAM (blocked on Mobile Safari).
 * - Automatically unloads GPU/WASM buffers after 5 minutes of inactivity.
 * - Returns `null` cleanly whenever disabled, incompatible, uninstalled, or without an
 *   active inference runner so `CoachLlmService` falls back instantly to Tier 1 / Tier 0.
 */

import type {
  CoachLlmGenerateOptions,
  CoachLlmProvider,
  CoachLlmTier,
} from './CoachLlmService';
import {
  DEFAULT_IDLE_UNLOAD_MS,
  detectDeviceAiCapabilities,
  getInstalledModelBinary,
  getModelDescriptor,
  getModelInstallState,
  isModelCompatibleWithDevice,
  markModelActivity,
  registerIdleUnloader,
  type DeviceAiCapabilities,
} from './LocalModelManager';

export type LocalWebGpuModelId = 'qwen3-0.6b-q4' | 'smollm2-360m-q4';

export const WEBGPU_LLM_MODEL_IDS: readonly LocalWebGpuModelId[] = [
  'qwen3-0.6b-q4',
  'smollm2-360m-q4',
] as const;

export const DEFAULT_WEBGPU_LLM_IDLE_MS = DEFAULT_IDLE_UNLOAD_MS;

export interface LocalWebGpuLlmRunner {
  id: string;
  /** Lazily initializes WebGPU shaders and uploads quantized weights. */
  load?(modelId: LocalWebGpuModelId, modelBytes: ArrayBuffer): Promise<void>;
  /** Generates a single grounded coaching or banter response. */
  generate(
    prompt: string,
    opts: CoachLlmGenerateOptions & { modelId: LocalWebGpuModelId },
  ): Promise<string | null>;
  /** Releases WebGPU buffers and destroys the local LLM session. */
  unload?(): void | Promise<void>;
}

export interface WebGpuLlmProviderOptions {
  idleUnloadMs?: number;
  detectCapabilities?: () => Promise<DeviceAiCapabilities>;
}

export class WebGpuLlmProvider implements CoachLlmProvider {
  readonly id: CoachLlmTier = 'tier2-local-webgpu';
  readonly label = 'Local WebGPU Mini-LLM (Tier 2)';

  private enabled = false;
  private preferredModelId: LocalWebGpuModelId = 'qwen3-0.6b-q4';
  private runner: LocalWebGpuLlmRunner | null = null;
  private loadedModelId: LocalWebGpuModelId | null = null;
  private readonly detectCapabilitiesFn: () => Promise<DeviceAiCapabilities>;
  private readonly idleUnloadMs: number;
  private readonly unregisterIdleFns: Array<() => void> = [];

  constructor(options: WebGpuLlmProviderOptions = {}) {
    this.idleUnloadMs = Math.max(100, options.idleUnloadMs ?? DEFAULT_WEBGPU_LLM_IDLE_MS);
    this.detectCapabilitiesFn =
      options.detectCapabilities ?? (() => detectDeviceAiCapabilities());

    for (const modelId of WEBGPU_LLM_MODEL_IDS) {
      this.unregisterIdleFns.push(
        registerIdleUnloader(modelId, () => this.unload(), this.idleUnloadMs),
      );
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(value: boolean): void {
    this.enabled = Boolean(value);
    if (!this.enabled) {
      void this.unload();
    }
  }

  getPreferredModelId(): LocalWebGpuModelId {
    return this.preferredModelId;
  }

  setPreferredModelId(modelId: LocalWebGpuModelId): void {
    if (this.preferredModelId !== modelId) {
      this.preferredModelId = modelId;
      if (this.loadedModelId && this.loadedModelId !== modelId) {
        void this.unload();
      }
    }
  }

  registerRunner(runner: LocalWebGpuLlmRunner | null): void {
    if (this.runner && this.runner !== runner) {
      void this.unload();
    }
    this.runner = runner;
    this.loadedModelId = null;
  }

  getRunner(): LocalWebGpuLlmRunner | null {
    return this.runner;
  }

  getLoadedModelId(): LocalWebGpuModelId | null {
    return this.loadedModelId;
  }

  /**
   * Resolves which installed WebGPU LLM pack should run, preferring `preferredModelId`.
   */
  async resolveInstalledModelId(): Promise<LocalWebGpuModelId | null> {
    const ordered: LocalWebGpuModelId[] = [
      this.preferredModelId,
      ...WEBGPU_LLM_MODEL_IDS.filter((id) => id !== this.preferredModelId),
    ];

    for (const modelId of ordered) {
      try {
        const state = await getModelInstallState(modelId);
        if (state.installed) {
          return modelId;
        }
      } catch {
        // Check next candidate pack.
      }
    }
    return null;
  }

  /**
   * True only when enabled, device passes desktop WebGPU + >= 4 GB RAM gate
   * (never Mobile Safari), and at least one supported WebGPU LLM pack is installed.
   */
  async isAvailable(): Promise<boolean> {
    if (!this.enabled) return false;

    const modelId = await this.resolveInstalledModelId();
    if (!modelId) return false;

    const descriptor = getModelDescriptor(modelId);
    if (!descriptor) return false;

    try {
      const caps = await this.detectCapabilitiesFn();
      if (caps.isMobile || caps.isMobileSafari) {
        return false;
      }
      const compat = isModelCompatibleWithDevice(descriptor, caps);
      return compat.compatible;
    } catch {
      return false;
    }
  }

  private async ensureLoaded(modelId: LocalWebGpuModelId): Promise<boolean> {
    if (!this.runner) return false;
    if (this.loadedModelId === modelId) return true;

    if (this.loadedModelId && this.loadedModelId !== modelId) {
      await this.unload();
    }

    const bytes = await getInstalledModelBinary(modelId);
    if (!bytes || bytes.byteLength <= 0) {
      return false;
    }

    if (typeof this.runner.load === 'function') {
      await this.runner.load(modelId, bytes);
    }

    this.loadedModelId = modelId;
    return true;
  }

  async generate(
    prompt: string,
    opts: CoachLlmGenerateOptions,
  ): Promise<string | null> {
    if (opts.signal?.aborted) return null;
    if (!this.runner) return null;

    const available = await this.isAvailable();
    if (!available) return null;

    const modelId = await this.resolveInstalledModelId();
    if (!modelId) return null;

    try {
      const loaded = await this.ensureLoaded(modelId);
      if (!loaded || opts.signal?.aborted) return null;

      markModelActivity(modelId);

      const raw = await this.runner.generate(prompt, {
        ...opts,
        modelId,
      });

      markModelActivity(modelId);

      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      return trimmed.length > 0 ? trimmed : null;
    } catch {
      return null;
    }
  }

  /**
   * Unloads GPU weights and resets session state without uninstalling cached model files.
   */
  async unload(): Promise<void> {
    this.loadedModelId = null;
    if (this.runner && typeof this.runner.unload === 'function') {
      try {
        await this.runner.unload();
      } catch {
        // Ignore teardown errors during idle unload.
      }
    }
  }

  dispose(): void {
    for (const unregister of this.unregisterIdleFns) {
      unregister();
    }
    this.unregisterIdleFns.length = 0;
    void this.unload();
  }
}

export const webGpuLlmProvider = new WebGpuLlmProvider();
