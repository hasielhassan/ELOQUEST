/**
 * ECO Opening Book & Transposition-Aware Position Hashing.
 *
 * Uses normalized 4-field EPD keys and a deterministic 64-bit Zobrist hash
 * (SplitMix64-seeded per piece/square/turn/castling/en-passant) so transpositions
 * resolve to identical keys and Game Review can accurately tag `Book` plies.
 */

import { Chess, type Square } from 'chess.js';
import { OPENINGS_CATALOG, type OpeningCatalogEntry } from '../../data/openings';
import type { PromotionPiece } from '../storage/types';

export interface OpeningMatch {
  eco: string;
  name: string;
  nameEs: string;
  matchedPlies: number;
  fenKey: string;
  zobristHex: string;
}

export interface IndexedOpening extends OpeningCatalogEntry {
  fenKey: string;
  zobristHex: string;
  plyCount: number;
}

interface OpeningsIndex {
  byFenKey: Map<string, IndexedOpening>;
  byZobristHex: Map<string, IndexedOpening>;
  bookPositions: Set<string>;
  entries: IndexedOpening[];
}

const STARTING_FEN_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
const PIECE_ORDER = 'PNBRQKpnbrqk';
const MASK_64 = (1n << 64n) - 1n;
const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;

/**
 * Deterministic SplitMix64 PRNG for generating 64-bit Zobrist keys.
 * Produces stable, platform-independent 64-bit BigInts with strong avalanche.
 */
function buildZobristTables(): {
  pieceSquare: bigint[]; // 12 * 64 = 768
  castling: bigint[]; // 4 (K, Q, k, q)
  epFile: bigint[]; // 8 (a..h)
  sideBlack: bigint;
} {
  let state = 0xcbf29ce484222325n; // FNV-1a 64-bit offset basis seed

  const next64 = (): bigint => {
    state = (state + 0x9e3779b97f4a7c15n) & MASK_64;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
    return (z ^ (z >> 31n)) & MASK_64;
  };

  const pieceSquare = new Array<bigint>(12 * 64);
  for (let i = 0; i < pieceSquare.length; i++) {
    pieceSquare[i] = next64();
  }
  const castling = [next64(), next64(), next64(), next64()];
  const epFile = Array.from({ length: 8 }, () => next64());
  const sideBlack = next64();

  return { pieceSquare, castling, epFile, sideBlack };
}

const ZOBRIST = buildZobristTables();

function parseBoardGrid(placement: string): string[][] {
  const ranks = placement.split('/');
  const grid: string[][] = [];
  for (let r = 0; r < 8; r++) {
    const row = new Array<string>(8).fill('');
    const rankStr = ranks[r] ?? '';
    let file = 0;
    for (let i = 0; i < rankStr.length && file < 8; i++) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        file += ch.charCodeAt(0) - 48;
      } else {
        row[file] = ch;
        file += 1;
      }
    }
    grid.push(row);
  }
  return grid;
}

/**
 * Polyglot-style en-passant normalization: only retain an en-passant square
 * when an opposing pawn actually occupies an adjacent file on the capture rank.
 */
function hasAdjacentEnPassantPawn(
  placement: string,
  turn: string,
  epSquare: string,
): boolean {
  if (!/^[a-h][36]$/.test(epSquare)) return false;
  const epFileIdx = epSquare.charCodeAt(0) - 97;
  const epRank = epSquare[1];
  // If White is to move, EP target is on rank 6 -> capturing White pawn must be on rank 5 (row index 3)
  // If Black is to move, EP target is on rank 3 -> capturing Black pawn must be on rank 4 (row index 4)
  if (turn === 'w' && epRank !== '6') return false;
  if (turn === 'b' && epRank !== '3') return false;

  const grid = parseBoardGrid(placement);
  const pawnRow = turn === 'w' ? 3 : 4;
  const pawnChar = turn === 'w' ? 'P' : 'p';

  const leftMatch = epFileIdx > 0 && grid[pawnRow][epFileIdx - 1] === pawnChar;
  const rightMatch = epFileIdx < 7 && grid[pawnRow][epFileIdx + 1] === pawnChar;
  return leftMatch || rightMatch;
}

/**
 * Normalizes a FEN string into a canonical 4-field transposition-safe EPD key:
 * `<piece-placement> <side> <castling-KQkq-or-dash> <valid-ep-or-dash>`.
 */
export function normalizeFenKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0] ?? '';
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const rawCastling = parts[2] ?? '-';
  let castling = '';
  for (const flag of ['K', 'Q', 'k', 'q']) {
    if (rawCastling.includes(flag)) castling += flag;
  }
  if (!castling) castling = '-';

  const rawEp = parts[3] ?? '-';
  const ep =
    rawEp !== '-' && hasAdjacentEnPassantPawn(placement, turn, rawEp)
      ? rawEp
      : '-';

  return `${placement} ${turn} ${castling} ${ep}`;
}

/**
 * Computes a deterministic 64-bit Zobrist hash (16 lowercase hex digits)
 * over the normalized transposition-safe FEN key.
 */
export function zobristKeyHex(fen: string): string {
  const normalized = normalizeFenKey(fen);
  const [placement, turn, castling, ep] = normalized.split(' ');
  const grid = parseBoardGrid(placement);

  let hash = 0n;
  for (let row = 0; row < 8; row++) {
    const rankFrom1 = 7 - row;
    for (let file = 0; file < 8; file++) {
      const ch = grid[row][file];
      if (!ch) continue;
      const pieceIdx = PIECE_ORDER.indexOf(ch);
      if (pieceIdx === -1) continue;
      const sqIdx = rankFrom1 * 8 + file;
      hash ^= ZOBRIST.pieceSquare[pieceIdx * 64 + sqIdx];
    }
  }

  if (turn === 'b') {
    hash ^= ZOBRIST.sideBlack;
  }

  if (castling.includes('K')) hash ^= ZOBRIST.castling[0];
  if (castling.includes('Q')) hash ^= ZOBRIST.castling[1];
  if (castling.includes('k')) hash ^= ZOBRIST.castling[2];
  if (castling.includes('q')) hash ^= ZOBRIST.castling[3];

  if (ep !== '-' && ep.length === 2) {
    const fileIdx = ep.charCodeAt(0) - 97;
    if (fileIdx >= 0 && fileIdx < 8) {
      hash ^= ZOBRIST.epFile[fileIdx];
    }
  }

  return (hash & MASK_64).toString(16).padStart(16, '0');
}

let cachedIndex: OpeningsIndex | null = null;

/**
 * Lazily indexes the entire ECO openings catalog by normalized FEN key and 64-bit Zobrist hash.
 */
export function getOpeningsIndex(): OpeningsIndex {
  if (cachedIndex) return cachedIndex;

  const byFenKey = new Map<string, IndexedOpening>();
  const byZobristHex = new Map<string, IndexedOpening>();
  const bookPositions = new Set<string>([STARTING_FEN_KEY]);
  const entries: IndexedOpening[] = [];

  for (const item of OPENINGS_CATALOG) {
    const chess = new Chess();
    let valid = true;

    for (const san of item.moves) {
      try {
        const res = chess.move(san);
        if (!res) {
          valid = false;
          break;
        }
        bookPositions.add(normalizeFenKey(chess.fen()));
      } catch {
        valid = false;
        break;
      }
    }

    if (!valid) continue;

    const fenKey = normalizeFenKey(chess.fen());
    const zobristHex = zobristKeyHex(chess.fen());
    const indexed: IndexedOpening = {
      ...item,
      fenKey,
      zobristHex,
      plyCount: item.moves.length,
    };
    entries.push(indexed);

    // Prefer deeper/more specific line if two entries ever land on the same position
    const existing = byFenKey.get(fenKey);
    if (!existing || indexed.plyCount >= existing.plyCount) {
      byFenKey.set(fenKey, indexed);
      byZobristHex.set(zobristHex, indexed);
    }
  }

  cachedIndex = { byFenKey, byZobristHex, bookPositions, entries };
  return cachedIndex;
}

/**
 * Returns true if the given FEN belongs to any known ECO opening line prefix or position.
 */
export function isBookPosition(fen: string): boolean {
  const index = getOpeningsIndex();
  return index.bookPositions.has(normalizeFenKey(fen));
}

/**
 * Looks up an exact opening name for a single FEN (transposition-aware).
 */
export function identifyOpeningFromFen(
  fen: string,
  plyHint = 0,
): OpeningMatch | null {
  const index = getOpeningsIndex();
  const fenKey = normalizeFenKey(fen);
  const found = index.byFenKey.get(fenKey);
  if (!found) return null;
  return {
    eco: found.eco,
    name: found.name,
    nameEs: found.nameEs,
    matchedPlies: plyHint > 0 ? plyHint : found.plyCount,
    fenKey: found.fenKey,
    zobristHex: found.zobristHex,
  };
}

function applySanOrUci(chess: Chess, token: string): boolean {
  const clean = token.trim();
  if (!clean) return false;
  try {
    if (UCI_MOVE_RE.test(clean)) {
      const from = clean.slice(0, 2).toLowerCase() as Square;
      const to = clean.slice(2, 4).toLowerCase() as Square;
      const promotion =
        clean.length === 5 ? (clean[4].toLowerCase() as PromotionPiece) : undefined;
      return Boolean(chess.move({ from, to, promotion }));
    }
    return Boolean(chess.move(clean));
  } catch {
    return false;
  }
}

/**
 * Identifies the deepest matching ECO opening from a sequence of SAN or UCI moves
 * (or optionally precomputed FENs after each ply). Fully transposition-aware.
 */
export function identifyOpeningFromMoves(
  sanOrUciMoves: readonly string[],
  fens?: readonly string[],
): OpeningMatch | null {
  const index = getOpeningsIndex();
  let bestMatch: OpeningMatch | null = null;

  if (fens && fens.length > 0) {
    // Support both [fenAfterPly1, ...] and [startFen, fenAfterPly1, ...]
    const startsWithInitial =
      normalizeFenKey(fens[0]) === STARTING_FEN_KEY &&
      fens.length === sanOrUciMoves.length + 1;
    const offset = startsWithInitial ? 1 : 0;

    for (let i = offset; i < fens.length; i++) {
      const ply = i - offset + 1;
      const fenKey = normalizeFenKey(fens[i]);
      const entry = index.byFenKey.get(fenKey);
      if (entry) {
        bestMatch = {
          eco: entry.eco,
          name: entry.name,
          nameEs: entry.nameEs,
          matchedPlies: ply,
          fenKey: entry.fenKey,
          zobristHex: entry.zobristHex,
        };
      }
    }
    return bestMatch;
  }

  const chess = new Chess();
  for (let i = 0; i < sanOrUciMoves.length; i++) {
    if (!applySanOrUci(chess, sanOrUciMoves[i])) break;
    const fenKey = normalizeFenKey(chess.fen());
    const entry = index.byFenKey.get(fenKey);
    if (entry) {
      bestMatch = {
        eco: entry.eco,
        name: entry.name,
        nameEs: entry.nameEs,
        matchedPlies: i + 1,
        fenKey: entry.fenKey,
        zobristHex: entry.zobristHex,
      };
    }
  }

  return bestMatch;
}

/**
 * Counts how many contiguous initial plies (from ply 1 onward) remain in opening book theory.
 */
export function countBookPrefixPlies(fensAfterPly: readonly string[]): number {
  const index = getOpeningsIndex();
  let count = 0;
  for (let i = 0; i < fensAfterPly.length; i++) {
    if (index.bookPositions.has(normalizeFenKey(fensAfterPly[i]))) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}
