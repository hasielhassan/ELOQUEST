/**
 * Unified opt-in local neural pack registry, device capability detector, and
 * offline-first IndexedDB (`eloquest_db_v1` `mlAssets`) + Cache API (`eloquest-ml-models-v1`)
 * lifecycle manager.
 *
 * Licensing invariant:
 * - Every pack in `LOCAL_MODEL_CATALOG` uses a GPL-3.0-compatible open license
 *   (`MIT` or `Apache-2.0`). AGPL and non-free models are strictly excluded.
 *
 * Runtime & PWA invariants:
 * - Models are strictly user-initiated opt-in downloads or local file imports.
 * - Model binaries live outside Workbox precache in `eloquest-ml-models-v1` / `mlAssets`.
 * - Single-threaded WASM (`numThreads: 1`) or WebGPU only (zero COOP/COEP / SharedArrayBuffer).
 * - Heavy packs are blocked on Mobile Safari to prevent iOS WKWebView Jetsam OOM crashes.
 */

import {
  idbClearStore,
  idbDelete,
  idbGet,
  idbPut,
} from '../storage/IndexedDbStore';
import type { Locale } from '../storage/types';

export type LocalModelPackId =
  | 'maia-2-int8'
  | 'qwen3-0.6b-q4'
  | 'smollm2-360m-q4'
  | 'kokoro-82m-q8';

export type LocalModelCategory = 'chess-prior' | 'coach-llm' | 'neural-tts';

export type LocalModelLicense = 'MIT' | 'Apache-2.0';

export type ModelIncompatibilityReason =
  | 'no_webgpu'
  | 'low_memory'
  | 'mobile_safari_oom';

export type ModelInstallStatus =
  | 'not_installed'
  | 'installing'
  | 'installed'
  | 'error';

export interface LocalModelDescriptor {
  id: LocalModelPackId;
  category: LocalModelCategory;
  name: string;
  version: string;
  license: LocalModelLicense;
  gpl3Compatible: true;
  approximateSizeMb: number;
  requiresWebGpu: boolean;
  minMemoryGb: number;
  blockMobileSafari: boolean;
  fileHint: string;
  description: Record<Locale, string>;
}

export interface DeviceAiCapabilities {
  hasWebGpu: boolean;
  webGpuAdapterAvailable: boolean;
  deviceMemoryGb: number | null;
  isMobileSafari: boolean;
  isMobile: boolean;
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
  storageAvailableBytes: number | null;
  hasCacheApi: boolean;
}

export interface ModelCompatibilityResult {
  compatible: boolean;
  reason?: ModelIncompatibilityReason;
}

export interface InstalledLocalModelRecord {
  id: LocalModelPackId;
  version: string;
  license: LocalModelLicense;
  sizeBytes: number;
  source: 'file' | 'url';
  fileName?: string;
  sourceUrl?: string;
  mimeType: string;
  sha256?: string;
  storageBackend: 'cache-api' | 'indexeddb';
  installedAt: number;
  lastUsedAt: number;
}

export interface ModelInstallState {
  id: LocalModelPackId;
  status: ModelInstallStatus;
  progress: number;
  installed: boolean;
  record: InstalledLocalModelRecord | null;
  error?: string;
}

export interface InstallModelFromUrlOptions {
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
  expectedSha256?: string;
  fetcher?: typeof fetch;
}

export interface CapabilityEnvironmentOverride {
  userAgent?: string;
  maxTouchPoints?: number;
  deviceMemory?: number | null;
  hasGpu?: boolean;
  requestAdapter?: () => Promise<unknown>;
  storageEstimate?: () => Promise<{ quota?: number; usage?: number }>;
  hasCacheApi?: boolean;
}

export const ML_MODEL_CACHE_NAME = 'eloquest-ml-models-v1';
export const DEFAULT_IDLE_UNLOAD_MS = 5 * 60 * 1000;

export const LOCAL_MODEL_CATALOG: readonly LocalModelDescriptor[] = [
  {
    id: 'maia-2-int8',
    category: 'chess-prior',
    name: 'Maia-2 Human Prior (INT8 ONNX)',
    version: '2.0-int8',
    license: 'MIT',
    gpl3Compatible: true,
    approximateSizeMb: 23,
    requiresWebGpu: false,
    minMemoryGb: 2,
    blockMobileSafari: false,
    fileHint: '.onnx',
    description: {
      en: 'Human-like move prior neural network for 1000 to 2000 Elo bots using single-threaded WASM or WebGPU.',
      es: 'Red neuronal de jugadas humanas para bots de 1000 a 2000 Elo usando WASM de un hilo o WebGPU.',
    },
  },
  {
    id: 'qwen3-0.6b-q4',
    category: 'coach-llm',
    name: 'Qwen3 0.6B Coach (Q4 WebGPU)',
    version: '0.6b-q4',
    license: 'Apache-2.0',
    gpl3Compatible: true,
    approximateSizeMb: 400,
    requiresWebGpu: true,
    minMemoryGb: 4,
    blockMobileSafari: true,
    fileHint: '.onnx / .bin',
    description: {
      en: 'Local desktop WebGPU mini-LLM for richer offline Coach Nova prose and bot banter.',
      es: 'Mini-LLM local por WebGPU en escritorio para explicaciones offline más ricas de Coach Nova y comentarios de bots.',
    },
  },
  {
    id: 'smollm2-360m-q4',
    category: 'coach-llm',
    name: 'SmolLM2 360M Coach (Q4 WebGPU)',
    version: '360m-q4',
    license: 'Apache-2.0',
    gpl3Compatible: true,
    approximateSizeMb: 230,
    requiresWebGpu: true,
    minMemoryGb: 4,
    blockMobileSafari: true,
    fileHint: '.onnx / .bin',
    description: {
      en: 'Compact desktop WebGPU mini-LLM for fast offline coaching rewrites on lighter GPUs.',
      es: 'Mini-LLM compacto por WebGPU en escritorio para redacción rápida offline en GPU más ligeras.',
    },
  },
  {
    id: 'kokoro-82m-q8',
    category: 'neural-tts',
    name: 'Kokoro-82M Neural Voice (Q8 ONNX)',
    version: '82m-q8',
    license: 'Apache-2.0',
    gpl3Compatible: true,
    approximateSizeMb: 80,
    requiresWebGpu: false,
    minMemoryGb: 2,
    blockMobileSafari: true,
    fileHint: '.onnx',
    description: {
      en: 'Offline bilingual neural voice synthesizer for natural English and Spanish move narration.',
      es: 'Sintetizador de voz neuronal bilingüe offline para narración natural en inglés y español.',
    },
  },
] as const;

const CATALOG_BY_ID = new Map<LocalModelPackId, LocalModelDescriptor>(
  LOCAL_MODEL_CATALOG.map((item) => [item.id, item]),
);

const META_KEY_PREFIX = 'meta:';
const BLOB_KEY_PREFIX = 'blob:';

interface TransientModelState {
  status: ModelInstallStatus;
  progress: number;
  error?: string;
}

interface IdleUnloaderEntry {
  unloadFn: () => void | Promise<void>;
  idleMs: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const transientStates = new Map<LocalModelPackId, TransientModelState>();
const knownInstalledIds = new Set<LocalModelPackId>();
const idleUnloaders = new Map<string, IdleUnloaderEntry>();
const changeListeners = new Set<() => void>();

function notifyChangeListeners(): void {
  for (const listener of changeListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors so storage lifecycle stays resilient.
    }
  }
}

export function subscribeLocalModelChanges(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function getModelDescriptor(
  id: LocalModelPackId,
): LocalModelDescriptor | undefined {
  return CATALOG_BY_ID.get(id);
}

function assertValidModelId(id: LocalModelPackId): LocalModelDescriptor {
  const descriptor = CATALOG_BY_ID.get(id);
  if (!descriptor) {
    throw new Error(`Unknown local model pack: ${String(id)}`);
  }
  return descriptor;
}

function cacheUrlForModel(id: LocalModelPackId): string {
  return `https://eloquest.local/ml-models/${encodeURIComponent(id)}`;
}

function metaKey(id: LocalModelPackId): string {
  return `${META_KEY_PREFIX}${id}`;
}

function blobKey(id: LocalModelPackId): string {
  return `${BLOB_KEY_PREFIX}${id}`;
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function hasCacheApiSupport(): boolean {
  try {
    return (
      typeof globalThis !== 'undefined' &&
      typeof globalThis.caches !== 'undefined' &&
      globalThis.caches !== null &&
      typeof globalThis.caches.open === 'function' &&
      typeof Response !== 'undefined'
    );
  } catch {
    return false;
  }
}

function detectMobileSafariUa(userAgent: string, maxTouchPoints: number): {
  isMobile: boolean;
  isMobileSafari: boolean;
} {
  const ua = userAgent || '';
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua);
  const isIpadDesktopMode = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isIosLike = isIosDevice || isIpadDesktopMode;
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIosLike || isAndroid || /Mobile/i.test(ua);

  // On iOS/iPadOS, all browsers run on WebKit with the same WKWebView Jetsam OOM ceiling.
  // Explicitly detect Safari on iOS/iPadOS as well as iOS WebKit shells.
  const isWebKit = /AppleWebKit/i.test(ua);
  const isMobileSafari = isIosLike && (isWebKit || /Safari/i.test(ua));

  return { isMobile, isMobileSafari };
}

/**
 * Safely detects browser WebGPU, device memory, Mobile Safari OOM risk, and
 * storage quota without throwing in Node/Vitest or privacy-hardened browsers.
 */
export async function detectDeviceAiCapabilities(
  override?: CapabilityEnvironmentOverride,
): Promise<DeviceAiCapabilities> {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          gpu?: { requestAdapter?: () => Promise<unknown> };
          deviceMemory?: number;
        })
      : undefined;

  const userAgent = override?.userAgent ?? nav?.userAgent ?? '';
  const maxTouchPoints = override?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const { isMobile, isMobileSafari } = detectMobileSafariUa(
    userAgent,
    maxTouchPoints,
  );

  let deviceMemoryGb: number | null = null;
  if (override && 'deviceMemory' in override) {
    deviceMemoryGb =
      typeof override.deviceMemory === 'number' &&
      Number.isFinite(override.deviceMemory) &&
      override.deviceMemory > 0
        ? override.deviceMemory
        : null;
  } else if (
    typeof nav?.deviceMemory === 'number' &&
    Number.isFinite(nav.deviceMemory) &&
    nav.deviceMemory > 0
  ) {
    deviceMemoryGb = nav.deviceMemory;
  }

  let hasWebGpu = false;
  let webGpuAdapterAvailable = false;
  if (override && 'hasGpu' in override) {
    hasWebGpu = Boolean(override.hasGpu);
    if (hasWebGpu && override.requestAdapter) {
      try {
        const adapter = await override.requestAdapter();
        webGpuAdapterAvailable = Boolean(adapter);
      } catch {
        webGpuAdapterAvailable = false;
      }
    } else {
      webGpuAdapterAvailable = hasWebGpu;
    }
  } else if (nav && typeof nav.gpu === 'object' && nav.gpu !== null) {
    hasWebGpu = true;
    if (typeof nav.gpu.requestAdapter === 'function') {
      try {
        const adapter = await nav.gpu.requestAdapter();
        webGpuAdapterAvailable = Boolean(adapter);
        // If GPU object exists but no adapter can be acquired, treat WebGPU as unusable.
        if (!webGpuAdapterAvailable) {
          hasWebGpu = false;
        }
      } catch {
        webGpuAdapterAvailable = false;
        hasWebGpu = false;
      }
    } else {
      webGpuAdapterAvailable = true;
    }
  }

  let storageQuotaBytes: number | null = null;
  let storageUsageBytes: number | null = null;
  let storageAvailableBytes: number | null = null;
  try {
    const estimateFn =
      override?.storageEstimate ??
      (nav?.storage && typeof nav.storage.estimate === 'function'
        ? () => nav.storage.estimate()
        : null);
    if (estimateFn) {
      const est = await estimateFn();
      if (typeof est?.quota === 'number' && Number.isFinite(est.quota)) {
        storageQuotaBytes = est.quota;
      }
      if (typeof est?.usage === 'number' && Number.isFinite(est.usage)) {
        storageUsageBytes = est.usage;
      }
      if (storageQuotaBytes !== null && storageUsageBytes !== null) {
        storageAvailableBytes = Math.max(0, storageQuotaBytes - storageUsageBytes);
      }
    }
  } catch {
    // Ignore storage estimate failures in restricted contexts.
  }

  const hasCacheApi =
    override && 'hasCacheApi' in override
      ? Boolean(override.hasCacheApi)
      : hasCacheApiSupport();

  return {
    hasWebGpu,
    webGpuAdapterAvailable,
    deviceMemoryGb,
    isMobileSafari,
    isMobile,
    storageQuotaBytes,
    storageUsageBytes,
    storageAvailableBytes,
    hasCacheApi,
  };
}

/**
 * Pure compatibility gate enforcing Mobile Safari OOM protection, WebGPU
 * availability, and minimum RAM thresholds before downloading or running a pack.
 */
export function isModelCompatibleWithDevice(
  pack: LocalModelDescriptor,
  caps: DeviceAiCapabilities,
): ModelCompatibilityResult {
  if (pack.blockMobileSafari && caps.isMobileSafari) {
    return { compatible: false, reason: 'mobile_safari_oom' };
  }
  if (pack.requiresWebGpu && !caps.hasWebGpu) {
    return { compatible: false, reason: 'no_webgpu' };
  }
  if (
    caps.deviceMemoryGb !== null &&
    Number.isFinite(caps.deviceMemoryGb) &&
    caps.deviceMemoryGb < pack.minMemoryGb
  ) {
    return { compatible: false, reason: 'low_memory' };
  }
  return { compatible: true };
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | undefined> {
  try {
    if (
      typeof globalThis === 'undefined' ||
      !globalThis.crypto?.subtle ||
      typeof globalThis.crypto.subtle.digest !== 'function'
    ) {
      return undefined;
    }
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return undefined;
  }
}

async function persistModelBinary(
  id: LocalModelPackId,
  buffer: ArrayBuffer,
  mimeType: string,
): Promise<'cache-api' | 'indexeddb'> {
  if (hasCacheApiSupport()) {
    try {
      const cache = await globalThis.caches.open(ML_MODEL_CACHE_NAME);
      const response = new Response(buffer.slice(0), {
        headers: {
          'Content-Type': mimeType || 'application/octet-stream',
          'Content-Length': String(buffer.byteLength),
        },
      });
      await cache.put(cacheUrlForModel(id), response);
      // Clean up any stale IndexedDB binary copy if migrating to Cache API.
      await idbDelete('mlAssets', blobKey(id));
      return 'cache-api';
    } catch {
      // Fall back to IndexedDB `mlAssets` store when Cache API rejects writes.
    }
  }

  await idbPut('mlAssets', blobKey(id), buffer.slice(0));
  return 'indexeddb';
}

async function readModelBinary(
  id: LocalModelPackId,
  record: InstalledLocalModelRecord,
): Promise<ArrayBuffer | null> {
  if (record.storageBackend === 'cache-api' && hasCacheApiSupport()) {
    try {
      const cache = await globalThis.caches.open(ML_MODEL_CACHE_NAME);
      const match = await cache.match(cacheUrlForModel(id));
      if (match) {
        return await match.arrayBuffer();
      }
    } catch {
      // Fall through to IndexedDB lookup.
    }
  }

  const stored = await idbGet<ArrayBuffer | Uint8Array | Blob>(
    'mlAssets',
    blobKey(id),
  );
  if (!stored) return null;
  if (stored instanceof ArrayBuffer) {
    return stored;
  }
  if (ArrayBuffer.isView(stored)) {
    return stored.buffer.slice(
      stored.byteOffset,
      stored.byteOffset + stored.byteLength,
    ) as ArrayBuffer;
  }
  if (typeof Blob !== 'undefined' && stored instanceof Blob) {
    return await stored.arrayBuffer();
  }
  return null;
}

async function deleteModelBinary(id: LocalModelPackId): Promise<void> {
  if (hasCacheApiSupport()) {
    try {
      const cache = await globalThis.caches.open(ML_MODEL_CACHE_NAME);
      await cache.delete(cacheUrlForModel(id));
    } catch {
      // Ignore Cache API deletion errors.
    }
  }
  await idbDelete('mlAssets', blobKey(id));
}

function validateModelDownloadUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('Model download URL is required.');
  }
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid model download URL.');
  }
  const isSecure = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (!isSecure && !isLocalHttp) {
    throw new Error('Model downloads require HTTPS or localhost.');
  }
  return parsed.toString();
}

/**
 * Synchronous best-effort hint reflecting whether a model pack has already been
 * observed as installed in the current session. Used by synchronous contracts
 * like `ExternalTtsProvider.isReady()`.
 */
export function isModelKnownInstalled(id: LocalModelPackId): boolean {
  return knownInstalledIds.has(id);
}

/**
 * Returns all currently installed opt-in local model pack IDs.
 */
export async function getInstalledModelIds(): Promise<LocalModelPackId[]> {
  const installed: LocalModelPackId[] = [];
  for (const descriptor of LOCAL_MODEL_CATALOG) {
    const record = await idbGet<InstalledLocalModelRecord>(
      'mlAssets',
      metaKey(descriptor.id),
    );
    if (record && record.id === descriptor.id && record.sizeBytes > 0) {
      installed.push(descriptor.id);
      knownInstalledIds.add(descriptor.id);
    } else {
      knownInstalledIds.delete(descriptor.id);
    }
  }
  return installed;
}

/**
 * Returns the current install status, progress, and stored metadata for a pack.
 */
export async function getModelInstallState(
  id: LocalModelPackId,
): Promise<ModelInstallState> {
  assertValidModelId(id);

  const transient = transientStates.get(id);
  if (transient && transient.status === 'installing') {
    return {
      id,
      status: 'installing',
      progress: transient.progress,
      installed: false,
      record: null,
    };
  }

  const record =
    (await idbGet<InstalledLocalModelRecord>('mlAssets', metaKey(id))) ?? null;

  if (record && record.sizeBytes > 0) {
    knownInstalledIds.add(id);
    return {
      id,
      status: 'installed',
      progress: 1,
      installed: true,
      record,
    };
  }

  knownInstalledIds.delete(id);

  if (transient && transient.status === 'error') {
    return {
      id,
      status: 'error',
      progress: 0,
      installed: false,
      record: null,
      error: transient.error,
    };
  }

  return {
    id,
    status: 'not_installed',
    progress: 0,
    installed: false,
    record: null,
  };
}

/**
 * Returns install states for every model pack in `LOCAL_MODEL_CATALOG`.
 */
export async function getAllModelInstallStates(): Promise<
  Record<LocalModelPackId, ModelInstallState>
> {
  const entries = await Promise.all(
    LOCAL_MODEL_CATALOG.map(async (item) => [
      item.id,
      await getModelInstallState(item.id),
    ]),
  );
  return Object.fromEntries(entries) as Record<
    LocalModelPackId,
    ModelInstallState
  >;
}

/**
 * Reads the stored binary payload for an installed model pack.
 */
export async function getInstalledModelBinary(
  id: LocalModelPackId,
): Promise<ArrayBuffer | null> {
  const record = await idbGet<InstalledLocalModelRecord>(
    'mlAssets',
    metaKey(id),
  );
  if (!record) {
    knownInstalledIds.delete(id);
    return null;
  }
  const binary = await readModelBinary(id, record);
  if (binary) {
    await touchModelLastUsed(id);
  }
  return binary;
}

/**
 * Updates `lastUsedAt` metadata and refreshes any registered idle auto-unload timer.
 */
export async function touchModelLastUsed(id: LocalModelPackId): Promise<void> {
  markModelActivity(id);
  const record = await idbGet<InstalledLocalModelRecord>(
    'mlAssets',
    metaKey(id),
  );
  if (!record) return;
  await idbPut('mlAssets', metaKey(id), {
    ...record,
    lastUsedAt: Date.now(),
  });
}

/**
 * Installs a local model pack from a user-selected `File` or `Blob`.
 * Works 100% offline for air-gapped or self-hosted deployments.
 */
export async function installLocalModelFromFile(
  id: LocalModelPackId,
  file: File | Blob,
  onProgress?: (progress: number) => void,
): Promise<InstalledLocalModelRecord> {
  const descriptor = assertValidModelId(id);

  if (!file || typeof file.arrayBuffer !== 'function' || file.size <= 0) {
    const errMsg = 'Selected model file is empty or unreadable.';
    transientStates.set(id, { status: 'error', progress: 0, error: errMsg });
    notifyChangeListeners();
    throw new Error(errMsg);
  }

  const report = (p: number) => {
    const clamped = clampProgress(p);
    transientStates.set(id, { status: 'installing', progress: clamped });
    onProgress?.(clamped);
    notifyChangeListeners();
  };

  report(0.05);

  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength <= 0) {
      throw new Error('Model binary payload is empty.');
    }

    report(0.55);

    const mimeType = file.type || 'application/octet-stream';
    const [storageBackend, sha256] = await Promise.all([
      persistModelBinary(id, buffer, mimeType),
      computeSha256Hex(buffer),
    ]);

    const now = Date.now();
    const fileName =
      'name' in file && typeof file.name === 'string' && file.name.trim()
        ? file.name.trim()
        : undefined;

    const record: InstalledLocalModelRecord = {
      id,
      version: descriptor.version,
      license: descriptor.license,
      sizeBytes: buffer.byteLength,
      source: 'file',
      fileName,
      mimeType,
      sha256,
      storageBackend,
      installedAt: now,
      lastUsedAt: now,
    };

    await idbPut('mlAssets', metaKey(id), record);
    knownInstalledIds.add(id);
    transientStates.delete(id);
    onProgress?.(1);
    notifyChangeListeners();
    return record;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to install local model file.';
    transientStates.set(id, { status: 'error', progress: 0, error: message });
    notifyChangeListeners();
    throw err;
  }
}

function concatUint8Arrays(chunks: readonly Uint8Array[], totalLength: number): ArrayBuffer {
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

/**
 * Installs an opt-in local model pack from an explicit user-initiated URL with
 * AbortSignal cancellation and streaming download progress.
 */
export async function installLocalModelFromUrl(
  id: LocalModelPackId,
  url: string,
  opts?: InstallModelFromUrlOptions,
): Promise<InstalledLocalModelRecord> {
  const descriptor = assertValidModelId(id);
  const safeUrl = validateModelDownloadUrl(url);
  const fetcher = opts?.fetcher ?? globalThis.fetch;

  if (typeof fetcher !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }

  if (opts?.signal?.aborted) {
    throw new DOMException('Model download aborted.', 'AbortError');
  }

  const report = (p: number) => {
    const clamped = clampProgress(p);
    transientStates.set(id, { status: 'installing', progress: clamped });
    opts?.onProgress?.(clamped);
    notifyChangeListeners();
  };

  report(0.02);

  try {
    const response = await fetcher(safeUrl, {
      method: 'GET',
      signal: opts?.signal,
    });

    if (!response.ok) {
      throw new Error(`Model download failed with HTTP ${response.status}.`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    const expectedTotal = contentLengthHeader
      ? parseInt(contentLengthHeader, 10)
      : NaN;
    const hasKnownLength = Number.isFinite(expectedTotal) && expectedTotal > 0;

    let buffer: ArrayBuffer;
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        if (opts?.signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw new DOMException('Model download aborted.', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          received += value.byteLength;
          if (hasKnownLength) {
            report(0.05 + 0.85 * Math.min(1, received / expectedTotal));
          } else {
            report(Math.min(0.85, 0.1 + received / (descriptor.approximateSizeMb * 1024 * 1024)));
          }
        }
      }
      buffer = concatUint8Arrays(chunks, received);
    } else {
      buffer = await response.arrayBuffer();
      report(0.85);
    }

    if (buffer.byteLength <= 0) {
      throw new Error('Downloaded model binary was empty.');
    }

    const sha256 = await computeSha256Hex(buffer);
    if (opts?.expectedSha256 && sha256) {
      if (sha256.toLowerCase() !== opts.expectedSha256.trim().toLowerCase()) {
        throw new Error('Downloaded model SHA-256 checksum mismatch.');
      }
    }

    const mimeType =
      response.headers.get('content-type') || 'application/octet-stream';
    const storageBackend = await persistModelBinary(id, buffer, mimeType);
    const now = Date.now();

    const record: InstalledLocalModelRecord = {
      id,
      version: descriptor.version,
      license: descriptor.license,
      sizeBytes: buffer.byteLength,
      source: 'url',
      sourceUrl: safeUrl,
      mimeType,
      sha256,
      storageBackend,
      installedAt: now,
      lastUsedAt: now,
    };

    await idbPut('mlAssets', metaKey(id), record);
    knownInstalledIds.add(id);
    transientStates.delete(id);
    opts?.onProgress?.(1);
    notifyChangeListeners();
    return record;
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      Boolean(opts?.signal?.aborted);
    if (isAbort) {
      transientStates.delete(id);
    } else {
      const message =
        err instanceof Error ? err.message : 'Failed to download local model.';
      transientStates.set(id, { status: 'error', progress: 0, error: message });
    }
    notifyChangeListeners();
    throw err;
  }
}

/**
 * Uninstalls a local model pack, deletes its stored binary and metadata,
 * and triggers any registered runtime unloader to free RAM/VRAM immediately.
 */
export async function uninstallLocalModel(id: LocalModelPackId): Promise<void> {
  assertValidModelId(id);

  await unloadModelNow(id);
  await deleteModelBinary(id);
  await idbDelete('mlAssets', metaKey(id));

  knownInstalledIds.delete(id);
  transientStates.delete(id);
  notifyChangeListeners();
}

function clearIdleTimer(entry: IdleUnloaderEntry): void {
  if (entry.timer !== null) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
}

/**
 * Registers an idle auto-unload callback for a loaded neural runtime.
 * Whenever `markModelActivity(id)` is called, the timer resets; after `idleMs`
 * of inactivity the unloader fires to release WASM/WebGPU buffers.
 */
export function registerIdleUnloader(
  id: LocalModelPackId | string,
  unloadFn: () => void | Promise<void>,
  idleMs: number = DEFAULT_IDLE_UNLOAD_MS,
): () => void {
  const existing = idleUnloaders.get(id);
  if (existing) {
    clearIdleTimer(existing);
  }

  const entry: IdleUnloaderEntry = {
    unloadFn,
    idleMs: Math.max(100, idleMs),
    timer: null,
  };
  idleUnloaders.set(id, entry);

  return () => {
    const current = idleUnloaders.get(id);
    if (current === entry) {
      clearIdleTimer(current);
      idleUnloaders.delete(id);
    }
  };
}

/**
 * Marks a model pack as actively used, scheduling or resetting its idle unload timer.
 */
export function markModelActivity(id: LocalModelPackId | string): void {
  const entry = idleUnloaders.get(id);
  if (!entry) return;

  clearIdleTimer(entry);
  entry.timer = setTimeout(() => {
    entry.timer = null;
    void Promise.resolve(entry.unloadFn()).catch(() => {
      // Ignore idle unload teardown errors.
    });
  }, entry.idleMs);
}

/**
 * Immediately invokes the registered unloader for `id` and cancels its pending idle timer.
 */
export async function unloadModelNow(id: LocalModelPackId | string): Promise<void> {
  const entry = idleUnloaders.get(id);
  if (!entry) return;
  clearIdleTimer(entry);
  try {
    await entry.unloadFn();
  } catch {
    // Ignore teardown failures during explicit unload.
  }
}

/**
 * Immediately unloads every registered neural runtime and clears all idle timers.
 */
export async function unloadAllModels(): Promise<void> {
  const ids = Array.from(idleUnloaders.keys());
  await Promise.all(ids.map((id) => unloadModelNow(id)));
}

/**
 * Clears in-memory manager state, idle timers, and `mlAssets` storage.
 * Intended for unit tests.
 */
export async function clearLocalModelManagerStateForTests(): Promise<void> {
  for (const entry of idleUnloaders.values()) {
    clearIdleTimer(entry);
  }
  transientStates.clear();
  knownInstalledIds.clear();
  await idbClearStore('mlAssets');
  if (hasCacheApiSupport()) {
    try {
      await globalThis.caches.delete(ML_MODEL_CACHE_NAME);
    } catch {
      // Ignore Cache API cleanup errors in tests.
    }
  }
}
