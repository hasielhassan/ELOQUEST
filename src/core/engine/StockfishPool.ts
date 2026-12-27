/**
 * Multi-worker Stockfish 19 WASM pool for parallel batch game review.
 *
 * Spawns 2–3 independent single-threaded `stockfish-19-lite-single.wasm` Web Workers
 * without SharedArrayBuffer or COOP/COEP headers, falling back safely to 1 worker
 * on low-core devices or constrained environments.
 */

import type { EngineAnalysisResult, EngineLine, PieceColor } from '../storage/types';
import {
  clampEngineDepth,
  clampEngineMultiPV,
  getStockfishWorkerUrl,
  getTurnFromFen,
} from './StockfishService';
import { parseBestMoveLine, parseInfoLine } from './UciParser';

export type EngineAnalysis = EngineAnalysisResult;

export interface BatchPositionRequest {
  ply: number;
  fen: string;
  depth: number;
  multiPV: number;
  movetimeMs?: number;
}

export interface BatchEvaluateOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export interface StockfishPoolOptions {
  /** Explicit worker count (clamped 1..3). Defaults to hardware-aware 1..3. */
  workerCount?: number;
  /** Optional custom factory (useful for tests or custom environments). */
  workerFactory?: () => Worker;
  /** Per-worker UCI boot timeout in ms (default 15000). */
  bootTimeoutMs?: number;
}

interface ActiveWorkerJob {
  fen: string;
  turn: PieceColor;
  linesMap: Map<number, EngineLine>;
  maxDepth: number;
  resolve: (result: EngineAnalysis) => void;
  reject: (err: Error) => void;
  timeoutId: ReturnType<typeof setTimeout>;
}

function createAbortError(message = 'Stockfish batch evaluation aborted'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

/**
 * Determines optimal single-threaded worker count (1..3) without SharedArrayBuffer.
 */
export function resolvePoolWorkerCount(requested?: number): number {
  if (typeof requested === 'number' && Number.isFinite(requested)) {
    return Math.max(1, Math.min(3, Math.round(requested)));
  }
  const cores =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 2;
  if (cores <= 2) return 1;
  if (cores <= 4) return 2;
  return 3;
}

class PoolWorker {
  private worker: Worker | null = null;
  private readyResolver: (() => void) | null = null;
  private activeJob: ActiveWorkerJob | null = null;
  private booted = false;
  private disposed = false;
  private readonly factory: () => Worker;
  private readonly bootTimeoutMs: number;

  constructor(factory: () => Worker, bootTimeoutMs: number) {
    this.factory = factory;
    this.bootTimeoutMs = bootTimeoutMs;
  }

  async boot(): Promise<void> {
    if (this.booted && this.worker) return;
    if (this.disposed) throw new Error('PoolWorker has been disposed');

    await new Promise<void>((resolve, reject) => {
      let worker: Worker | null = null;
      let bootTimeout: ReturnType<typeof setTimeout> | null = null;
      let uciReady = false;

      const fail = (err: Error) => {
        if (bootTimeout) {
          clearTimeout(bootTimeout);
          bootTimeout = null;
        }
        if (worker) {
          try {
            worker.terminate();
          } catch {
            // Ignore cleanup failure
          }
        }
        this.worker = null;
        this.booted = false;
        reject(err);
      };

      try {
        worker = this.factory();
        this.worker = worker;

        bootTimeout = setTimeout(() => {
          if (!uciReady) {
            fail(new Error('Stockfish pool worker initialization timed out'));
          }
        }, this.bootTimeoutMs);

        worker.onmessage = (event: MessageEvent) => {
          const line =
            typeof event.data === 'string' ? event.data : String(event.data);
          this.handleLine(line);

          const trimmed = line.trim();
          if (trimmed === 'uciok' && !uciReady) {
            worker?.postMessage('isready');
          } else if (trimmed === 'readyok') {
            if (!uciReady) {
              uciReady = true;
              this.booted = true;
              if (bootTimeout) {
                clearTimeout(bootTimeout);
                bootTimeout = null;
              }
              resolve();
            }
            if (this.readyResolver) {
              const r = this.readyResolver;
              this.readyResolver = null;
              r();
            }
          }
        };

        worker.onerror = (err) => {
          const message = err.message || 'Stockfish pool worker error';
          if (!uciReady) {
            fail(new Error(message));
            return;
          }
          if (this.activeJob) {
            const job = this.activeJob;
            this.activeJob = null;
            clearTimeout(job.timeoutId);
            job.reject(new Error(message));
          }
        };

        worker.postMessage('uci');
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private handleLine(rawLine: string): void {
    const line = rawLine.trim();
    if (!this.activeJob) return;

    const info = parseInfoLine(line, this.activeJob.turn);
    if (info) {
      this.activeJob.linesMap.set(info.multipv, info);
      if (info.depth > this.activeJob.maxDepth) {
        this.activeJob.maxDepth = info.depth;
      }
      return;
    }

    const best = parseBestMoveLine(line);
    if (best) {
      const job = this.activeJob;
      this.activeJob = null;
      clearTimeout(job.timeoutId);
      const sorted = Array.from(job.linesMap.values()).sort(
        (a, b) => a.multipv - b.multipv,
      );
      job.resolve({
        fen: job.fen,
        bestMove: best.bestMove,
        ponder: best.ponder,
        depth: job.maxDepth,
        lines: sorted,
      });
    }
  }

  private waitForReady(): Promise<void> {
    return new Promise<void>((resolve) => {
      if (!this.worker) {
        resolve();
        return;
      }
      this.readyResolver = resolve;
      this.worker.postMessage('isready');
      setTimeout(() => {
        if (this.readyResolver === resolve) {
          this.readyResolver = null;
          resolve();
        }
      }, 1500);
    });
  }

  async evaluate(req: BatchPositionRequest, signal?: AbortSignal): Promise<EngineAnalysis> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (!this.worker || !this.booted) {
      await this.boot();
    }
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (!this.worker) {
      throw new Error('Stockfish pool worker unavailable');
    }

    const multiPV = clampEngineMultiPV(req.multiPV);
    const depth = clampEngineDepth(req.depth);
    const turn = getTurnFromFen(req.fen);

    this.worker.postMessage('setoption name UCI_LimitStrength value false');
    this.worker.postMessage('setoption name Skill Level value 20');
    this.worker.postMessage(`setoption name MultiPV value ${multiPV}`);
    await this.waitForReady();

    if (signal?.aborted) {
      throw createAbortError();
    }

    this.worker.postMessage(`position fen ${req.fen}`);

    return new Promise<EngineAnalysis>((resolve, reject) => {
      const maxWait = (req.movetimeMs ?? 12000) + 8000;
      const timeoutId = setTimeout(() => {
        if (this.activeJob?.resolve === resolve) {
          this.worker?.postMessage('stop');
        }
      }, maxWait);

      const onAbort = () => {
        if (this.activeJob?.resolve === resolve) {
          const job = this.activeJob;
          this.activeJob = null;
          clearTimeout(job.timeoutId);
          this.worker?.postMessage('stop');
          job.reject(createAbortError());
        }
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const cleanupAndResolve = (res: EngineAnalysis) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(res);
      };

      const cleanupAndReject = (err: Error) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      };

      this.activeJob = {
        fen: req.fen,
        turn,
        linesMap: new Map(),
        maxDepth: 0,
        resolve: cleanupAndResolve,
        reject: cleanupAndReject,
        timeoutId,
      };

      if (req.movetimeMs) {
        this.worker?.postMessage(`go movetime ${req.movetimeMs}`);
      } else {
        this.worker?.postMessage(`go depth ${depth}`);
      }
    });
  }

  stop(): void {
    if (this.activeJob) {
      this.worker?.postMessage('stop');
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.activeJob) {
      const job = this.activeJob;
      this.activeJob = null;
      clearTimeout(job.timeoutId);
      job.reject(createAbortError('Stockfish pool disposed'));
    }
    this.readyResolver = null;
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore termination failure
      }
      this.worker = null;
    }
    this.booted = false;
  }
}

/**
 * Parallel batch evaluator backed by 1–3 single-threaded Stockfish 19 WASM workers.
 */
export class StockfishPool {
  private workers: PoolWorker[] = [];
  private initPromise: Promise<void> | null = null;
  private readonly targetWorkers: number;
  private readonly workerFactory: () => Worker;
  private readonly bootTimeoutMs: number;

  constructor(options: StockfishPoolOptions = {}) {
    this.targetWorkers = resolvePoolWorkerCount(options.workerCount);
    this.bootTimeoutMs = options.bootTimeoutMs ?? 15000;
    this.workerFactory =
      options.workerFactory ??
      (() => {
        if (typeof Worker === 'undefined') {
          throw new Error('Web Workers are not supported in this environment.');
        }
        return new Worker(getStockfishWorkerUrl());
      });
  }

  /** Number of currently active booted workers. */
  get activeWorkerCount(): number {
    return this.workers.length;
  }

  /** Initializes up to `targetWorkers` single-threaded WASM workers with safe 1-worker fallback. */
  async init(): Promise<void> {
    if (this.workers.length > 0) return;
    if (this.initPromise) return this.initPromise;

    const bootAll = (async () => {
      const desired = this.targetWorkers;
      const spawned: PoolWorker[] = [];

      // Boot workers concurrently; degrade safely if secondary workers fail on constrained devices.
      const attempts = Array.from({ length: desired }, async () => {
        const w = new PoolWorker(this.workerFactory, this.bootTimeoutMs);
        await w.boot();
        return w;
      });

      const settled = await Promise.allSettled(attempts);
      let firstErr: Error | null = null;
      for (const res of settled) {
        if (res.status === 'fulfilled') {
          spawned.push(res.value);
        } else if (!firstErr) {
          firstErr =
            res.reason instanceof Error
              ? res.reason
              : new Error(String(res.reason));
        }
      }

      if (spawned.length === 0) {
        // Final 1-worker sequential fallback attempt
        try {
          const single = new PoolWorker(this.workerFactory, this.bootTimeoutMs);
          await single.boot();
          spawned.push(single);
        } catch (fallbackErr) {
          this.initPromise = null;
          throw firstErr ??
            (fallbackErr instanceof Error
              ? fallbackErr
              : new Error(String(fallbackErr)));
        }
      }

      this.workers = spawned;
    })();

    this.initPromise = bootAll;
    return bootAll;
  }

  /**
   * Evaluates a batch of chess positions in parallel across the worker pool.
   * Returns an ordered Map keyed by each request's `ply` matching input order.
   */
  async evaluateBatch(
    positions: Array<BatchPositionRequest>,
    opts: BatchEvaluateOptions = {},
  ): Promise<Map<number, EngineAnalysis>> {
    const total = positions.length;
    if (total === 0) {
      return new Map<number, EngineAnalysis>();
    }

    if (opts.signal?.aborted) {
      throw createAbortError();
    }

    await this.init();

    if (opts.signal?.aborted) {
      throw createAbortError();
    }

    const activeWorkers = this.workers;
    if (activeWorkers.length === 0) {
      throw new Error('StockfishPool has no available workers.');
    }

    const rawResults = new Map<number, EngineAnalysis>();
    let cursor = 0;
    let completed = 0;

    const runWorkerLoop = async (worker: PoolWorker): Promise<void> => {
      while (true) {
        if (opts.signal?.aborted) {
          throw createAbortError();
        }
        const index = cursor;
        if (index >= total) return;
        cursor += 1;

        const req = positions[index];
        const analysis = await worker.evaluate(req, opts.signal);
        rawResults.set(req.ply, analysis);
        completed += 1;
        opts.onProgress?.(completed, total);
      }
    };

    const concurrency = Math.min(activeWorkers.length, total);
    await Promise.all(
      activeWorkers.slice(0, concurrency).map((w) => runWorkerLoop(w)),
    );

    if (opts.signal?.aborted) {
      throw createAbortError();
    }

    // Preserve exact input ply ordering
    const ordered = new Map<number, EngineAnalysis>();
    for (const pos of positions) {
      const item = rawResults.get(pos.ply);
      if (item) {
        ordered.set(pos.ply, item);
      }
    }
    return ordered;
  }

  /** Terminates all workers in the pool and releases WASM memory. */
  dispose(): void {
    for (const w of this.workers) {
      w.dispose();
    }
    this.workers = [];
    this.initPromise = null;
  }
}

export function createStockfishPool(options?: StockfishPoolOptions): StockfishPool {
  return new StockfishPool(options);
}
