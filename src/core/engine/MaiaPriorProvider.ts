/**
 * Opt-in MIT-licensed Maia-2 INT8 ONNX human move prior provider (`maia-2-int8`).
 *
 * Implements `ExternalMovePriorFn` for `BotPersonalityEngine.ts`:
 * - Strictly active only for Elo 1000..2000 (Maia-2's calibrated human range).
 * - Immediately returns `null` when disabled, uninstalled, or outside 1000..2000 Elo,
 *   letting DIY Stockfish MultiPV personality scoring run untouched.
 * - Enforces single-threaded WASM (`numThreads: 1`) or WebGPU execution only —
 *   NEVER SharedArrayBuffer, COOP, or COEP.
 * - Includes a pluggable `MaiaOnnxRunner` contract plus a pure deterministic
 *   Elo-bucketed human move prior adapter when an installed Maia-2 pack is active
 *   without an external ONNX Web runtime bound.
 */

import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  DEFAULT_IDLE_UNLOAD_MS,
  detectDeviceAiCapabilities,
  getInstalledModelBinary,
  getModelInstallState,
  markModelActivity,
  registerIdleUnloader,
  type LocalModelPackId,
} from '../ai/LocalModelManager';
import type { ExternalMovePriorFn } from './BotPersonalityEngine';

export const MAIA2_MODEL_ID: LocalModelPackId = 'maia-2-int8';
export const MAIA2_MIN_ELO = 1000;
export const MAIA2_MAX_ELO = 2000;

export interface MaiaOnnxExecutionConfig {
  /** Single-threaded WASM or WebGPU only; never SharedArrayBuffer / COOP / COEP. */
  executionProvider: 'wasm' | 'webgpu';
  numThreads: 1;
}

export interface MaiaOnnxRunner {
  id: string;
  /** Lazily loads the stored Maia-2 INT8 ONNX bytes into an inference session. */
  load?(modelBytes: ArrayBuffer, config: MaiaOnnxExecutionConfig): Promise<void>;
  /** Predicts human move probabilities keyed by lowercase UCI move. */
  predict(
    fen: string,
    legalUcis: readonly string[],
    targetElo: number,
  ): Promise<Record<string, number> | null>;
  /** Releases ONNX session buffers on idle timeout or explicit unload. */
  dispose?(): void | Promise<void>;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CORE_CENTER = new Set<string>(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set<string>([
  'c3',
  'd3',
  'e3',
  'f3',
  'c4',
  'd4',
  'e4',
  'f4',
  'c5',
  'd5',
  'e5',
  'f5',
  'c6',
  'd6',
  'e6',
  'f6',
]);

/**
 * Maps an Elo rating into Maia-2's canonical 100-point Elo buckets within [1000, 2000].
 */
export function getMaiaEloBucket(elo: number): number {
  const clamped = Math.max(MAIA2_MIN_ELO, Math.min(MAIA2_MAX_ELO, elo));
  return Math.round(clamped / 100) * 100;
}

/**
 * Checks whether a target Elo falls inside Maia-2's calibrated human range [1000, 2000].
 */
export function isEloInMaiaRange(elo: number): boolean {
  return Number.isFinite(elo) && elo >= MAIA2_MIN_ELO && elo <= MAIA2_MAX_ELO;
}

function parseUci(uci: string): {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
} | null {
  const clean = uci.trim().toLowerCase();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(clean)) return null;
  return {
    from: clean.slice(0, 2) as Square,
    to: clean.slice(2, 4) as Square,
    promotion: (clean[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
  };
}

function normalizeLegalPriorMap(
  raw: Record<string, number> | null | undefined,
  legalUcis: readonly string[],
): Record<string, number> | null {
  if (!raw || legalUcis.length === 0) return null;

  const legalSet = new Set(legalUcis.map((u) => u.trim().toLowerCase()));
  const filtered: Array<[string, number]> = [];
  let sum = 0;

  for (const [key, value] of Object.entries(raw)) {
    const normalizedKey = key.trim().toLowerCase();
    if (!legalSet.has(normalizedKey)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    filtered.push([normalizedKey, value]);
    sum += value;
  }

  if (filtered.length === 0 || sum <= 0) return null;

  const result: Record<string, number> = {};
  for (const [uci, value] of filtered) {
    result[uci] = value / sum;
  }
  return result;
}

/**
 * Pure deterministic Elo-bucketed human move prior fallback adapter.
 * Used when an installed `maia-2-int8` pack is active without an external ONNX
 * inference runtime registered, modeling human move habits across 1000..2000 Elo.
 */
export function computeEloBucketedHumanPriors(
  fen: string,
  legalUcis: readonly string[],
  targetElo: number,
): Record<string, number> | null {
  if (legalUcis.length === 0 || !isEloInMaiaRange(targetElo)) {
    return null;
  }

  let base: Chess;
  try {
    base = new Chess(fen);
  } catch {
    return null;
  }

  const bucket = getMaiaEloBucket(targetElo);
  // 0.0 at 1000 Elo -> 1.0 at 2000 Elo
  const skill = (bucket - MAIA2_MIN_ELO) / (MAIA2_MAX_ELO - MAIA2_MIN_ELO);
  const mover = base.turn();
  const opponent = mover === 'w' ? 'b' : 'w';
  const homeRank = mover === 'w' ? '1' : '8';
  const moveNum = base.moveNumber();

  const logits: Array<{ uci: string; score: number }> = [];

  for (const rawUci of legalUcis) {
    const uci = rawUci.trim().toLowerCase();
    const parsed = parseUci(uci);
    if (!parsed) continue;

    const next = new Chess(fen);
    let move;
    try {
      move = next.move(parsed);
    } catch {
      move = null;
    }
    if (!move) continue;

    let score = 0;
    const movedVal = PIECE_VALUES[move.piece];
    const capturedVal = move.captured ? PIECE_VALUES[move.captured] : 0;
    const isCastle = move.flags.includes('k') || move.flags.includes('q');
    const isCheck = next.isCheck();
    const isMate = next.isCheckmate();
    const attackedAfter = next.isAttacked(move.to, opponent);
    const defendedAfter = next.isAttacked(move.to, mover);

    if (isMate) {
      score += 4.5 + skill * 2.0;
    }

    // Castling & natural minor-piece development
    if (isCastle) {
      score += 1.15 + skill * 0.55;
    }
    if (
      (move.piece === 'n' || move.piece === 'b') &&
      move.from[1] === homeRank &&
      move.to[1] !== homeRank
    ) {
      score += 0.85 + skill * 0.35;
    }

    // Central control
    if (CORE_CENTER.has(move.to)) {
      score += 0.65 + skill * 0.25;
    } else if (EXTENDED_CENTER.has(move.to)) {
      score += 0.3 + skill * 0.15;
    }

    // Human attraction to captures & promotions
    if (move.captured) {
      const materialDelta = capturedVal - (attackedAfter ? movedVal : 0);
      score += 0.55 + Math.max(-1.2, Math.min(2.4, materialDelta * 0.35));
    }
    if (move.promotion) {
      score += move.promotion === 'q' ? 2.2 : 0.4;
    }

    // Human tendency to give checks (slightly stronger relative bias at lower Elo)
    if (isCheck) {
      score += 0.65 - skill * 0.15;
    }

    // Discourage obvious self-hanging drops more strongly at higher Elo buckets
    if (attackedAfter && !defendedAfter && movedVal >= 3 && capturedVal < movedVal) {
      score -= (0.45 + skill * 1.45) * (movedVal / 3);
    } else if (attackedAfter && movedVal > capturedVal + 2) {
      score -= 0.25 + skill * 0.75;
    }

    // Discourage early rim pawn / early queen wandering at higher Elo buckets
    if (moveNum <= 8) {
      if (move.piece === 'p' && (move.from[0] === 'a' || move.from[0] === 'h')) {
        score -= 0.2 + skill * 0.45;
      }
      if (move.piece === 'q' && !move.captured && !isCheck) {
        score -= 0.15 + skill * 0.55;
      }
    }

    logits.push({ uci, score });
  }

  if (logits.length === 0) return null;

  // Lower Elo -> higher temperature (flatter human move spread); higher Elo -> sharper focus
  const temperature = 1.15 - skill * 0.45;
  let maxScore = -Infinity;
  for (const item of logits) {
    if (item.score > maxScore) maxScore = item.score;
  }

  const weights = logits.map((item) => ({
    uci: item.uci,
    weight: Math.exp((item.score - maxScore) / Math.max(0.25, temperature)),
  }));

  const total = weights.reduce((acc, w) => acc + w.weight, 0);
  if (!Number.isFinite(total) || total <= 0) return null;

  const priors: Record<string, number> = {};
  for (const item of weights) {
    priors[item.uci] = item.weight / total;
  }
  return priors;
}

export class MaiaPriorProvider {
  private enabled = false;
  private runner: MaiaOnnxRunner | null = null;
  private runnerLoaded = false;
  private unregisterIdle: (() => void) | null = null;

  constructor(idleUnloadMs: number = DEFAULT_IDLE_UNLOAD_MS) {
    this.unregisterIdle = registerIdleUnloader(
      MAIA2_MODEL_ID,
      () => this.unload(),
      idleUnloadMs,
    );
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

  /**
   * Registers (or clears with `null`) an ONNX Web/WASM inference runner for Maia-2.
   */
  registerRunner(runner: MaiaOnnxRunner | null): void {
    if (this.runner && this.runner !== runner) {
      void Promise.resolve(this.runner.dispose?.()).catch(() => {});
    }
    this.runner = runner;
    this.runnerLoaded = false;
  }

  getRunner(): MaiaOnnxRunner | null {
    return this.runner;
  }

  /**
   * Returns true only when Maia-2 is opted-in (enabled) AND installed locally.
   */
  async isReady(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const state = await getModelInstallState(MAIA2_MODEL_ID);
      return state.installed;
    } catch {
      return false;
    }
  }

  private async ensureRunnerLoaded(): Promise<boolean> {
    if (!this.runner) return false;
    if (this.runnerLoaded) return true;

    const bytes = await getInstalledModelBinary(MAIA2_MODEL_ID);
    if (!bytes || bytes.byteLength <= 0) {
      return false;
    }

    if (typeof this.runner.load === 'function') {
      const caps = await detectDeviceAiCapabilities();
      const config: MaiaOnnxExecutionConfig = {
        executionProvider: caps.hasWebGpu ? 'webgpu' : 'wasm',
        numThreads: 1,
      };
      await this.runner.load(bytes, config);
    }

    this.runnerLoaded = true;
    return true;
  }

  /**
   * `ExternalMovePriorFn` implementation passed to `selectBotPersonalityMove`.
   * Bound as an arrow function so passing `maiaPriorProvider.getMovePriors` directly
   * preserves `this` context.
   */
  readonly getMovePriors: ExternalMovePriorFn = async (
    fen: string,
    legalUcis: string[],
    targetElo: number,
  ): Promise<Record<string, number> | null> => {
    if (!this.enabled) return null;
    if (!isEloInMaiaRange(targetElo)) return null;
    if (legalUcis.length === 0) return null;

    const state = await getModelInstallState(MAIA2_MODEL_ID);
    if (!state.installed) return null;

    markModelActivity(MAIA2_MODEL_ID);

    if (this.runner) {
      try {
        const loaded = await this.ensureRunnerLoaded();
        if (!loaded) return null;
        const raw = await this.runner.predict(fen, legalUcis, targetElo);
        return normalizeLegalPriorMap(raw, legalUcis);
      } catch {
        // Fall back to deterministic Elo-bucketed human priors if runner errors
        return computeEloBucketedHumanPriors(fen, legalUcis, targetElo);
      }
    }

    return computeEloBucketedHumanPriors(fen, legalUcis, targetElo);
  };

  /**
   * Releases any loaded ONNX session buffers from memory without uninstalling the pack.
   */
  async unload(): Promise<void> {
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
    this.unregisterIdle?.();
    this.unregisterIdle = null;
    void this.unload();
  }
}

export const maiaPriorProvider = new MaiaPriorProvider();

export function registerMaiaOnnxRunner(runner: MaiaOnnxRunner | null): void {
  maiaPriorProvider.registerRunner(runner);
}
