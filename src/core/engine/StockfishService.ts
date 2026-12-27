import { assetUrl } from '../utils/assets';
import type {
  EngineAnalysisResult,
  EngineLine,
  PieceColor,
} from '../storage/types';
import { parseBestMoveLine, parseInfoLine } from './UciParser';

export type EngineStatus = 'idle' | 'loading' | 'ready' | 'error';

export const STOCKFISH_WORKER_PATH = 'engine/stockfish-19-lite-single.js';
export const MIN_ENGINE_DEPTH = 1;
export const MAX_ENGINE_DEPTH = 20;
export const MIN_ENGINE_MULTIPV = 1;
export const MAX_ENGINE_MULTIPV = 12;

export function getStockfishWorkerUrl(): string {
  return assetUrl(STOCKFISH_WORKER_PATH);
}

export function clampEngineMultiPV(value?: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1;
  return Math.max(MIN_ENGINE_MULTIPV, Math.min(MAX_ENGINE_MULTIPV, n));
}

export function clampEngineDepth(value?: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 12;
  return Math.max(MIN_ENGINE_DEPTH, Math.min(MAX_ENGINE_DEPTH, n));
}

export function getTurnFromFen(fen: string): PieceColor {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'b' : 'w';
}

export interface AnalyzeOptions {
  fen: string;
  depth?: number;
  movetimeMs?: number;
  multiPV?: number;
  elo?: number; // When set, configures UCI_LimitStrength + UCI_Elo
  skillLevel?: number; // 0..20
  /** Enable Stockfish UCI_Chess960 mode for Fischer Random positions (defaults to false). */
  chess960?: boolean;
  onUpdate?: (lines: EngineLine[], depth: number) => void;
}

interface ActiveRequest {
  fen: string;
  turn: PieceColor;
  linesMap: Map<number, EngineLine>;
  maxDepth: number;
  onUpdate?: (lines: EngineLine[], depth: number) => void;
  resolve: (result: EngineAnalysisResult) => void;
  reject: (err: Error) => void;
  timeoutId: ReturnType<typeof setTimeout>;
}

/**
 * Client-side Stockfish 19 WASM Web Worker Manager.
 * Runs completely in-browser with zero backend dependency, serializing UCI
 * requests cleanly and supporting instant cancellation & ELO calibration.
 */
class StockfishClient {
  private worker: Worker | null = null;
  private status: EngineStatus = 'idle';
  private initPromise: Promise<void> | null = null;
  private statusListeners = new Set<(status: EngineStatus) => void>();
  private queue: Array<() => Promise<void>> = [];
  private processingQueue = false;
  private activeRequest: ActiveRequest | null = null;
  private readyResolver: (() => void) | null = null;
  private uciChess960 = false;

  getStatus(): EngineStatus {
    return this.status;
  }

  isChess960Mode(): boolean {
    return this.uciChess960;
  }

  subscribeStatus(listener: (status: EngineStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(next: EngineStatus): void {
    this.status = next;
    this.statusListeners.forEach((fn) => fn(next));
  }

  async init(): Promise<void> {
    if (this.status === 'ready' && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.setStatus('loading');

    const bootPromise = new Promise<void>((resolve, reject) => {
      let worker: Worker | null = null;
      let bootTimeout: ReturnType<typeof setTimeout> | null = null;

      const failBoot = (err: Error) => {
        if (bootTimeout) {
          clearTimeout(bootTimeout);
          bootTimeout = null;
        }
        if (worker) {
          try {
            worker.terminate();
          } catch {
            // Ignore termination error
          }
          if (this.worker === worker) {
            this.worker = null;
          }
        }
        this.initPromise = null;
        this.uciChess960 = false;
        this.setStatus('error');
        reject(err);
      };

      try {
        if (typeof Worker === 'undefined') {
          throw new Error('Web Workers are not supported in this browser.');
        }

        const workerUrl = getStockfishWorkerUrl();
        worker = new Worker(workerUrl);
        this.worker = worker;
        this.uciChess960 = false;

        let uciReady = false;
        bootTimeout = setTimeout(() => {
          if (!uciReady) {
            failBoot(new Error('Stockfish initialization timed out'));
          }
        }, 15000);

        worker.onmessage = (event: MessageEvent) => {
          const line =
            typeof event.data === 'string' ? event.data : String(event.data);
          this.handleEngineLine(line);

          if (line.trim() === 'uciok' && !uciReady) {
            worker?.postMessage('isready');
          } else if (line.trim() === 'readyok') {
            if (!uciReady) {
              uciReady = true;
              if (bootTimeout) {
                clearTimeout(bootTimeout);
                bootTimeout = null;
              }
              this.setStatus('ready');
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
          const message = err.message || 'Stockfish worker error';
          if (!uciReady) {
            failBoot(new Error(message));
            return;
          }
          this.initPromise = null;
          this.setStatus('error');
          if (this.activeRequest) {
            const req = this.activeRequest;
            this.activeRequest = null;
            clearTimeout(req.timeoutId);
            req.reject(new Error(message));
          }
        };

        worker.postMessage('uci');
      } catch (err) {
        failBoot(err instanceof Error ? err : new Error(String(err)));
      }
    });

    this.initPromise = bootPromise;
    return bootPromise;
  }

  private handleEngineLine(rawLine: string): void {
    const line = rawLine.trim();
    if (!this.activeRequest) return;

    const info = parseInfoLine(line, this.activeRequest.turn);
    if (info) {
      this.activeRequest.linesMap.set(info.multipv, info);
      if (info.depth > this.activeRequest.maxDepth) {
        this.activeRequest.maxDepth = info.depth;
      }
      if (this.activeRequest.onUpdate) {
        const sorted = this.getSortedLines(this.activeRequest.linesMap);
        this.activeRequest.onUpdate(sorted, this.activeRequest.maxDepth);
      }
      return;
    }

    const best = parseBestMoveLine(line);
    if (best) {
      const req = this.activeRequest;
      this.activeRequest = null;
      clearTimeout(req.timeoutId);
      const sorted = this.getSortedLines(req.linesMap);
      req.resolve({
        fen: req.fen,
        bestMove: best.bestMove,
        ponder: best.ponder,
        depth: req.maxDepth,
        lines: sorted,
      });
    }
  }

  private getSortedLines(map: Map<number, EngineLine>): EngineLine[] {
    return Array.from(map.values()).sort((a, b) => a.multipv - b.multipv);
  }

  private send(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  private waitForReady(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.readyResolver = resolve;
      this.send('isready');
      setTimeout(() => {
        if (this.readyResolver === resolve) {
          this.readyResolver = null;
          resolve();
        }
      }, 1500);
    });
  }

  stopCurrent(): void {
    if (this.activeRequest) {
      this.send('stop');
    }
  }

  /**
   * Queues a Stockfish search/analysis request so concurrent UI requests
   * never interleave UCI stdout lines.
   */
  analyze(options: AnalyzeOptions): Promise<EngineAnalysisResult> {
    return new Promise<EngineAnalysisResult>((resolve, reject) => {
      const task = async () => {
        try {
          await this.init();
          if (!this.worker) throw new Error('Stockfish unavailable');

          const turn: PieceColor = getTurnFromFen(options.fen);
          const multiPV = clampEngineMultiPV(options.multiPV);
          const wantChess960 = Boolean(options.chess960);

          if (wantChess960 !== this.uciChess960) {
            this.send(`setoption name UCI_Chess960 value ${wantChess960 ? 'true' : 'false'}`);
            this.uciChess960 = wantChess960;
          }

          this.send(`setoption name MultiPV value ${multiPV}`);

          if (typeof options.elo === 'number') {
            // Stockfish UCI_Elo valid range is 1320..3190; for lower tiers combine Skill Level + shallow depth.
            if (options.elo >= 1320) {
              const clamped = Math.min(3190, Math.round(options.elo));
              this.send('setoption name UCI_LimitStrength value true');
              this.send(`setoption name UCI_Elo value ${clamped}`);
            } else {
              this.send('setoption name UCI_LimitStrength value false');
              const skill = Math.max(
                0,
                Math.min(20, options.skillLevel ?? Math.round(((options.elo - 400) / 1000) * 6)),
              );
              this.send(`setoption name Skill Level value ${skill}`);
            }
          } else {
            this.send('setoption name UCI_LimitStrength value false');
            this.send('setoption name Skill Level value 20');
          }

          await this.waitForReady();
          this.send(`position fen ${options.fen}`);

          const result = await new Promise<EngineAnalysisResult>((res, rej) => {
            const maxWait = (options.movetimeMs ?? 8000) + 7000;
            const timeoutId = setTimeout(() => {
              if (this.activeRequest?.resolve === res) {
                this.send('stop');
              }
            }, maxWait);

            this.activeRequest = {
              fen: options.fen,
              turn,
              linesMap: new Map(),
              maxDepth: 0,
              onUpdate: options.onUpdate,
              resolve: res,
              reject: rej,
              timeoutId,
            };

            if (options.movetimeMs) {
              this.send(`go movetime ${options.movetimeMs}`);
            } else {
              const depth = clampEngineDepth(options.depth);
              this.send(`go depth ${depth}`);
            }
          });

          resolve(result);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };

      this.queue.push(task);
      void this.drainQueue();
    });
  }

  /**
   * Alias for `analyze` supporting optional `chess960` mode.
   */
  analyzePosition(options: AnalyzeOptions): Promise<EngineAnalysisResult> {
    return this.analyze(options);
  }

  /**
   * Computes a calibrated bot reply for a target ELO (600..2400).
   */
  async getBotMove(
    fen: string,
    targetElo: number,
    options?: { chess960?: boolean },
  ): Promise<EngineAnalysisResult> {
    const chess960 = options?.chess960;
    if (targetElo <= 700) {
      return this.analyze({ fen, depth: 2, elo: targetElo, skillLevel: 0, multiPV: 1, chess960 });
    }
    if (targetElo <= 1050) {
      return this.analyze({ fen, depth: 4, elo: targetElo, skillLevel: 3, multiPV: 1, chess960 });
    }
    if (targetElo <= 1450) {
      return this.analyze({
        fen,
        depth: 7,
        elo: Math.max(1320, targetElo),
        multiPV: 1,
        chess960,
      });
    }
    if (targetElo <= 1850) {
      return this.analyze({ fen, depth: 10, elo: targetElo, multiPV: 1, chess960 });
    }
    return this.analyze({ fen, depth: 13, elo: targetElo, multiPV: 1, chess960 });
  }

  newGame(): void {
    if (this.worker && this.status === 'ready') {
      this.send('ucinewgame');
    }
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) {
        await next();
      }
    }
    this.processingQueue = false;
  }

  terminate(): void {
    this.stopCurrent();
    this.worker?.terminate();
    this.worker = null;
    this.initPromise = null;
    this.uciChess960 = false;
    this.setStatus('idle');
  }
}

export const stockfishService = new StockfishClient();
