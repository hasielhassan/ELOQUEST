/**
 * Pure TypeScript Fischer Random (Chess960) generator and validator
 * implementing Reinhard Scharnagl's canonical #0–959 numbering.
 *
 * Zero external dependencies. Standard chess is position #518 (`RNBQKBNR`).
 */

export const CHESS960_MIN_ID = 0;
export const CHESS960_MAX_ID = 959;
export const CHESS960_STANDARD_ID = 518;

export interface Chess960Position {
  /** Scharnagl position number in 0..959 (518 = standard chess). */
  id: number;
  /** Uppercase 8-character White back rank from a-file to h-file (e.g. "RNBQKBNR"). */
  backRank: string;
  /**
   * Standard X-FEN string accepted by both chess.js and Stockfish UCI_Chess960
   * (`KQkq` unambiguously encodes both outermost starting rooks on rank 1/8).
   */
  fen: string;
  /** Shredder-FEN castling rights using rook file letters (e.g. "AHah", "FHfh"). */
  shredderCastling: string;
  /** Full Shredder-FEN string using rook file letters for castling availability. */
  shredderFen: string;
}

/**
 * Canonical 10 two-knight placements among the 5 empty squares remaining
 * after placing both bishops and the queen (Scharnagl / Krabbe table).
 */
const KNIGHT_PLACEMENT_TABLE: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 3],
  [2, 4],
  [3, 4],
] as const;

const FILES_UPPER = 'ABCDEFGH';
const FILES_LOWER = 'abcdefgh';

/**
 * Returns true if the given Scharnagl ID corresponds to the standard chess starting array (#518).
 */
export function isStandardStartPosition(id: number): boolean {
  return id === CHESS960_STANDARD_ID;
}

/**
 * Validates that an 8-character back-rank string obeys all Chess960 starting rules:
 * - Exactly 8 squares containing 2 R, 2 N, 2 B, 1 Q, 1 K
 * - Bishops occupy opposite-colored squares (one even file index, one odd file index)
 * - King sits strictly between the two rooks (leftRook < king < rightRook)
 */
export function validateChess960BackRank(backRank: string): boolean {
  if (typeof backRank !== 'string' || backRank.length !== 8) {
    return false;
  }

  const counts: Record<string, number> = { R: 0, N: 0, B: 0, Q: 0, K: 0 };
  const bishopFiles: number[] = [];
  const rookFiles: number[] = [];
  let kingFile = -1;

  for (let file = 0; file < 8; file++) {
    const ch = backRank[file];
    if (!(ch in counts)) return false;
    counts[ch] += 1;
    if (ch === 'B') bishopFiles.push(file);
    else if (ch === 'R') rookFiles.push(file);
    else if (ch === 'K') kingFile = file;
  }

  if (
    counts.R !== 2 ||
    counts.N !== 2 ||
    counts.B !== 2 ||
    counts.Q !== 1 ||
    counts.K !== 1
  ) {
    return false;
  }

  if (bishopFiles.length !== 2 || rookFiles.length !== 2 || kingFile === -1) {
    return false;
  }

  // Opposite-colored squares on rank 1: one bishop on an even file (a,c,e,g), one on odd (b,d,f,h)
  if ((bishopFiles[0] % 2) === (bishopFiles[1] % 2)) {
    return false;
  }

  // King must be strictly between the queenside and kingside rooks
  return rookFiles[0] < kingFile && kingFile < rookFiles[1];
}

/**
 * Generates the exact 8-character uppercase White back rank for a Scharnagl Chess960 ID (0..959).
 * Position #518 always yields `"RNBQKBNR"`.
 */
export function generateChess960BackRank(id: number): string {
  if (!Number.isInteger(id) || id < CHESS960_MIN_ID || id > CHESS960_MAX_ID) {
    throw new RangeError(
      `Chess960 position ID must be an integer between ${CHESS960_MIN_ID} and ${CHESS960_MAX_ID}, received ${String(id)}.`,
    );
  }

  const rank: Array<string | null> = new Array<string | null>(8).fill(null);

  // 1. Light-square bishop on rank 1 (files b=1, d=3, f=5, h=7)
  const bLight = id % 4;
  const n2 = Math.floor(id / 4);
  rank[bLight * 2 + 1] = 'B';

  // 2. Dark-square bishop on rank 1 (files a=0, c=2, e=4, g=6)
  const bDark = n2 % 4;
  const n3 = Math.floor(n2 / 4);
  rank[bDark * 2] = 'B';

  // 3. Queen on one of the 6 remaining empty squares
  const queenSlot = n3 % 6;
  const n4 = Math.floor(n3 / 6);
  const emptyAfterBishops = collectEmptyIndices(rank);
  rank[emptyAfterBishops[queenSlot]] = 'Q';

  // 4. Two knights on 2 of the 5 remaining empty squares
  const [nSlotA, nSlotB] = KNIGHT_PLACEMENT_TABLE[n4];
  const emptyAfterQueen = collectEmptyIndices(rank);
  rank[emptyAfterQueen[nSlotA]] = 'N';
  rank[emptyAfterQueen[nSlotB]] = 'N';

  // 5. Remaining 3 empty squares strictly receive Rook, King, Rook from left to right
  const finalEmpty = collectEmptyIndices(rank);
  rank[finalEmpty[0]] = 'R';
  rank[finalEmpty[1]] = 'K';
  rank[finalEmpty[2]] = 'R';

  return rank.join('');
}

function collectEmptyIndices(rank: ReadonlyArray<string | null>): number[] {
  const indices: number[] = [];
  for (let i = 0; i < rank.length; i++) {
    if (rank[i] === null) indices.push(i);
  }
  return indices;
}

/**
 * Computes Shredder-FEN castling flags from the rook files of a validated back rank
 * (e.g. `"RNBQKBNR"` -> `"AHah"`, `"BBQNNRKR"` -> `"FHfh"`).
 */
export function getShredderCastlingFlags(backRank: string): string {
  if (!validateChess960BackRank(backRank)) {
    return '-';
  }
  const rookFiles: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (backRank[i] === 'R') rookFiles.push(i);
  }
  const whiteFlags = `${FILES_UPPER[rookFiles[0]]}${FILES_UPPER[rookFiles[1]]}`;
  const blackFlags = `${FILES_LOWER[rookFiles[0]]}${FILES_LOWER[rookFiles[1]]}`;
  return `${whiteFlags}${blackFlags}`;
}

/**
 * Selects a uniform random Chess960 Scharnagl position ID in 0..959.
 */
export function pickRandomChess960Id(): number {
  const range = CHESS960_MAX_ID - CHESS960_MIN_ID + 1; // 960
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    // Rejection sampling over uint16 to eliminate modulo bias (65536 % 960 = 256)
    const limit = Math.floor(65536 / range) * range;
    const buf = new Uint16Array(1);
    while (true) {
      globalThis.crypto.getRandomValues(buf);
      if (buf[0] < limit) {
        return buf[0] % range;
      }
    }
  }
  return Math.floor(Math.random() * range);
}

/**
 * Generates and validates a complete Chess960 starting position.
 * Picks a random ID in 0..959 when `id` is omitted.
 */
export function generateChess960Position(id?: number): Chess960Position {
  const resolvedId = id === undefined ? pickRandomChess960Id() : id;
  const backRank = generateChess960BackRank(resolvedId);

  if (!validateChess960BackRank(backRank)) {
    throw new Error(`Generated Chess960 back rank "${backRank}" failed invariant validation.`);
  }

  const blackBackRank = backRank.toLowerCase();
  const boardPlacement = `${blackBackRank}/pppppppp/8/8/8/8/PPPPPPPP/${backRank}`;
  const shredderCastling = getShredderCastlingFlags(backRank);

  return {
    id: resolvedId,
    backRank,
    fen: `${boardPlacement} w KQkq - 0 1`,
    shredderCastling,
    shredderFen: `${boardPlacement} w ${shredderCastling} - 0 1`,
  };
}
