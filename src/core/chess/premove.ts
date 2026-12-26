/**
 * Pure client-side chess premove engine.
 * Computes geometrically reachable pseudo-legal premove targets (ignoring blocking pieces
 * that may move before our turn), detects promotion premoves, and validates executability
 * via chess.js once it becomes the player's turn.
 */

import { Chess, type Square } from 'chess.js';
import type { PieceColor, PromotionPiece } from '../storage/types';
import { coordsToSquare, squareToCoords } from './ChessRules';

export interface PremoveSpec {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

const SQUARE_RE = /^[a-h][1-8]$/;

const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

const BISHOP_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ROOK_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const QUEEN_DIRS: ReadonlyArray<readonly [number, number]> = [
  ...BISHOP_DIRS,
  ...ROOK_DIRS,
];

function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

function addRayTargets(
  row: number,
  col: number,
  dirs: ReadonlyArray<readonly [number, number]>,
  out: string[],
): void {
  for (const [dr, dc] of dirs) {
    let r = row + dr;
    let c = col + dc;
    while (inBounds(r, c)) {
      out.push(coordsToSquare(r, c));
      r += dr;
      c += dc;
    }
  }
}

/**
 * Reads the piece at `square` directly from the FEN board placement field
 * so premove target generation never fails on partial or unusual FENs.
 */
function getPieceFromFen(
  fen: string,
  square: string,
): { color: PieceColor; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' } | null {
  if (!SQUARE_RE.test(square)) return null;
  const placement = fen.trim().split(/\s+/)[0];
  if (!placement) return null;
  const ranks = placement.split('/');
  if (ranks.length !== 8) return null;

  const { row, col } = squareToCoords(square);
  const rankStr = ranks[row];
  if (!rankStr) return null;

  let file = 0;
  for (let i = 0; i < rankStr.length; i++) {
    const ch = rankStr[i];
    if (ch >= '1' && ch <= '8') {
      file += Number(ch);
      if (file > col) return null;
      continue;
    }
    if (file === col) {
      const lower = ch.toLowerCase();
      if (
        lower === 'p' ||
        lower === 'n' ||
        lower === 'b' ||
        lower === 'r' ||
        lower === 'q' ||
        lower === 'k'
      ) {
        return {
          color: ch === lower ? 'b' : 'w',
          type: lower,
        };
      }
      return null;
    }
    file += 1;
    if (file > col) return null;
  }
  return null;
}

/**
 * Returns geometrically reachable premove target squares for a piece of `color` on `fromSquare`.
 * - Pawns: forward 1, forward 2 from start rank, and both diagonal capture squares
 * - Knights: all in-bounds L-jumps
 * - Bishops / Rooks / Queens: full geometric rays ignoring blocking pieces
 * - Kings: 1-square neighbors plus available castling target squares on the home rank
 */
export function getPseudoLegalPremoveTargets(
  fen: string,
  fromSquare: string,
  color: PieceColor,
): string[] {
  const sq = fromSquare.trim().toLowerCase();
  const piece = getPieceFromFen(fen, sq);
  if (!piece || piece.color !== color) return [];

  const { row, col } = squareToCoords(sq);
  const targets: string[] = [];

  switch (piece.type) {
    case 'p': {
      const dr = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      if (inBounds(row + dr, col)) {
        targets.push(coordsToSquare(row + dr, col));
      }
      if (row === startRow && inBounds(row + 2 * dr, col)) {
        targets.push(coordsToSquare(row + 2 * dr, col));
      }
      if (inBounds(row + dr, col - 1)) {
        targets.push(coordsToSquare(row + dr, col - 1));
      }
      if (inBounds(row + dr, col + 1)) {
        targets.push(coordsToSquare(row + dr, col + 1));
      }
      break;
    }
    case 'n': {
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        const r = row + dr;
        const c = col + dc;
        if (inBounds(r, c)) {
          targets.push(coordsToSquare(r, c));
        }
      }
      break;
    }
    case 'b': {
      addRayTargets(row, col, BISHOP_DIRS, targets);
      break;
    }
    case 'r': {
      addRayTargets(row, col, ROOK_DIRS, targets);
      break;
    }
    case 'q': {
      addRayTargets(row, col, QUEEN_DIRS, targets);
      break;
    }
    case 'k': {
      for (const [dr, dc] of QUEEN_DIRS) {
        const r = row + dr;
        const c = col + dc;
        if (inBounds(r, c)) {
          targets.push(coordsToSquare(r, c));
        }
      }
      const fenParts = fen.trim().split(/\s+/);
      const castlingField = fenParts.length >= 3 ? fenParts[2] : 'KQkq';
      if (color === 'w' && sq === 'e1') {
        if (castlingField.includes('K')) targets.push('g1');
        if (castlingField.includes('Q')) targets.push('c1');
      } else if (color === 'b' && sq === 'e8') {
        if (castlingField.includes('k')) targets.push('g8');
        if (castlingField.includes('q')) targets.push('c8');
      }
      break;
    }
  }

  return targets;
}

/**
 * Returns true when a premove from `fromSquare` to `toSquare` by `color` is a pawn
 * advancing onto its promotion rank via a pseudo-legal premove target.
 */
export function needsPremovePromotion(
  fen: string,
  fromSquare: string,
  toSquare: string,
  color: PieceColor,
): boolean {
  const from = fromSquare.trim().toLowerCase();
  const to = toSquare.trim().toLowerCase();
  if (!SQUARE_RE.test(from) || !SQUARE_RE.test(to)) return false;

  const piece = getPieceFromFen(fen, from);
  if (!piece || piece.color !== color || piece.type !== 'p') return false;

  const promoRank = color === 'w' ? '8' : '1';
  if (to[1] !== promoRank) return false;

  return getPseudoLegalPremoveTargets(fen, from, color).includes(to);
}

/**
 * Validates whether a queued premove is strictly legal in `fen` (once it becomes
 * the local player's turn) using chess.js.
 */
export function isPremoveExecutable(fen: string, premove: PremoveSpec): boolean {
  const from = premove.from.trim().toLowerCase();
  const to = premove.to.trim().toLowerCase();
  if (!SQUARE_RE.test(from) || !SQUARE_RE.test(to)) return false;

  try {
    const game = new Chess(fen);
    const legalMoves = game.moves({ square: from as Square, verbose: true });
    return legalMoves.some((m) => {
      if (m.to !== to) return false;
      if (m.promotion) {
        return !premove.promotion || m.promotion === premove.promotion;
      }
      return true;
    });
  } catch {
    return false;
  }
}
