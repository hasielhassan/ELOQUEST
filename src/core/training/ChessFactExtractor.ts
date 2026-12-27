/**
 * Pure deterministic tactical & positional chess fact extractor (Tier 0 Grounding).
 *
 * Inspects exact board geometry via `chess.js` before and after a move (plus the engine's
 * recommended best move & PV) so Coach explanations are 100% grounded in real chess facts
 * with zero hallucinations.
 */

import { Chess, type Square } from 'chess.js';
import type { MoveQuality, PieceColor, PromotionPiece } from '../storage/types';

export type ChessPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type GamePhase = 'opening' | 'middlegame' | 'endgame';
export type CastleSide = 'kingside' | 'queenside';

export type TacticalMotif =
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discoveredAttack'
  | 'hangingPiece'
  | 'mateThreat'
  | 'backRank'
  | 'sacrifice'
  | 'centerControl'
  | 'kingSafety';

export interface MotifDetail {
  motif: TacticalMotif;
  source: 'played' | 'missed';
  attackerSquare?: string;
  attackerPiece?: ChessPieceType;
  targetSquares: string[];
  targetPieces: ChessPieceType[];
}

export interface MoveFactsInput {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  playedSan: string;
  bestUci?: string;
  bestSan?: string;
  pvUci?: string[];
  evalBeforeCp: number;
  evalAfterCp: number;
  quality: MoveQuality;
  openingName?: string;
}

export interface MoveFacts {
  moverColor: PieceColor;
  fromSquare: string;
  toSquare: string;
  playedUci: string;
  playedSan: string;
  bestUci: string | null;
  bestSan: string | null;
  pvUci: string[];
  pvSan: string[];
  pieceMoved: ChessPieceType;
  capturedPiece: ChessPieceType | null;
  promotion: PromotionPiece | null;
  castling: CastleSide | null;
  isCheck: boolean;
  isCheckmate: boolean;
  isSacrifice: boolean;
  gamePhase: GamePhase;
  evalBeforeCp: number;
  evalAfterCp: number;
  cpDeltaForMover: number;
  pvMaterialDelta: number;
  quality: MoveQuality;
  openingName: string | null;
  motifs: TacticalMotif[];
  missedMotifs: TacticalMotif[];
  motifDetails: MotifDetail[];
  hangingEnemySquares: string[];
  hangingOwnSquares: string[];
}

interface BoardCell {
  type: ChessPieceType;
  color: PieceColor;
  square: string;
  row: number;
  col: number;
}

const PIECE_VALUE: Record<ChessPieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PHASE_WEIGHT: Record<ChessPieceType, number> = {
  p: 0,
  n: 1,
  b: 1,
  r: 2,
  q: 4,
  k: 0,
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const FILES = 'abcdefgh';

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

const KING_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const DIAG_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const ALL_SLIDER_DIRS: ReadonlyArray<readonly [number, number]> = [
  ...DIAG_DIRS,
  ...ORTHO_DIRS,
];

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function sqToRC(sq: string): { row: number; col: number } {
  return {
    row: 8 - parseInt(sq[1], 10),
    col: FILES.indexOf(sq[0]),
  };
}

function oppositeColor(c: PieceColor): PieceColor {
  return c === 'w' ? 'b' : 'w';
}

function buildGrid(chess: Chess): (BoardCell | null)[][] {
  const raw = chess.board();
  return raw.map((rank, row) =>
    rank.map((cell, col) =>
      cell
        ? {
            type: cell.type as ChessPieceType,
            color: cell.color as PieceColor,
            square: cell.square,
            row,
            col,
          }
        : null,
    ),
  );
}

function getSliderDirs(type: ChessPieceType): ReadonlyArray<readonly [number, number]> {
  if (type === 'b') return DIAG_DIRS;
  if (type === 'r') return ORTHO_DIRS;
  if (type === 'q') return ALL_SLIDER_DIRS;
  return [];
}

/**
 * Returns all coordinates pseudo-legally attacked by the piece at (row, col).
 */
function getAttackedCoords(
  grid: (BoardCell | null)[][],
  piece: BoardCell,
): Array<{ row: number; col: number }> {
  const out: Array<{ row: number; col: number }> = [];
  const { row, col, type, color } = piece;

  if (type === 'p') {
    const dr = color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(nr, nc)) out.push({ row: nr, col: nc });
    }
    return out;
  }

  if (type === 'n') {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(nr, nc)) out.push({ row: nr, col: nc });
    }
    return out;
  }

  if (type === 'k') {
    for (const [dr, dc] of KING_OFFSETS) {
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(nr, nc)) out.push({ row: nr, col: nc });
    }
    return out;
  }

  const dirs = getSliderDirs(type);
  for (const [dr, dc] of dirs) {
    let nr = row + dr;
    let nc = col + dc;
    while (inBounds(nr, nc)) {
      out.push({ row: nr, col: nc });
      if (grid[nr][nc] !== null) break;
      nr += dr;
      nc += dc;
    }
  }
  return out;
}

/**
 * Finds all pieces of `byColor` attacking `(targetRow, targetCol)`.
 */
function getAttackersOf(
  grid: (BoardCell | null)[][],
  targetRow: number,
  targetCol: number,
  byColor: PieceColor,
): BoardCell[] {
  const attackers: BoardCell[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = grid[r][c];
      if (!cell || cell.color !== byColor) continue;
      const attacked = getAttackedCoords(grid, cell);
      if (attacked.some((a) => a.row === targetRow && a.col === targetCol)) {
        attackers.push(cell);
      }
    }
  }
  return attackers;
}

function computeMaterialFor(grid: (BoardCell | null)[][], color: PieceColor): number {
  let total = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = grid[r][c];
      if (cell && cell.color === color && cell.type !== 'k') {
        total += PIECE_VALUE[cell.type];
      }
    }
  }
  return total;
}

function detectGamePhase(
  grid: (BoardCell | null)[][],
  fen: string,
  hasOpeningName: boolean,
): GamePhase {
  let phaseScore = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = grid[r][c];
      if (cell) phaseScore += PHASE_WEIGHT[cell.type];
    }
  }

  const parts = fen.trim().split(/\s+/);
  const fullmove = parseInt(parts[5] ?? '1', 10) || 1;

  if (phaseScore <= 8) return 'endgame';
  if ((fullmove <= 10 || (hasOpeningName && fullmove <= 14)) && phaseScore >= 16) {
    return 'opening';
  }
  return 'middlegame';
}

function hasImmediateMateThreat(fenAfter: string, attackerColor: PieceColor): boolean {
  try {
    const chess = new Chess(fenAfter);
    if (chess.isCheckmate()) return true;
    // Only test null-move mate-in-1 threat if opponent is not already in check
    if (chess.inCheck()) return false;

    const parts = fenAfter.trim().split(/\s+/);
    if (parts.length < 4) return false;
    parts[1] = attackerColor;
    parts[3] = '-';
    const flippedFen = parts.join(' ');
    const probe = new Chess(flippedFen);
    const legal = probe.moves({ verbose: true });
    for (const m of legal) {
      if (m.san.endsWith('#')) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function isKingTrappedOnBackRank(
  grid: (BoardCell | null)[][],
  kingColor: PieceColor,
): { trapped: boolean; kingSquare: string | null } {
  const backRow = kingColor === 'w' ? 7 : 0;
  const shieldRow = kingColor === 'w' ? 6 : 1;

  let kingCol = -1;
  let kingSquare: string | null = null;
  for (let c = 0; c < 8; c++) {
    const cell = grid[backRow][c];
    if (cell && cell.color === kingColor && cell.type === 'k') {
      kingCol = c;
      kingSquare = cell.square;
      break;
    }
  }
  if (kingCol === -1 || !kingSquare) {
    return { trapped: false, kingSquare: null };
  }

  let ownPawnsBlocking = 0;
  let escapeSquares = 0;
  for (let dc = -1; dc <= 1; dc++) {
    const nc = kingCol + dc;
    if (!inBounds(shieldRow, nc)) continue;
    const shieldCell = grid[shieldRow][nc];
    if (shieldCell && shieldCell.color === kingColor && shieldCell.type === 'p') {
      ownPawnsBlocking += 1;
    } else if (!shieldCell) {
      escapeSquares += 1;
    }
  }

  return {
    trapped: ownPawnsBlocking >= 2 && escapeSquares === 0,
    kingSquare,
  };
}

function detectPinOrSkewerForSlider(
  grid: (BoardCell | null)[][],
  slider: BoardCell,
  enemyColor: PieceColor,
): Array<{
  motif: 'pin' | 'skewer';
  first: BoardCell;
  second: BoardCell;
}> {
  const results: Array<{ motif: 'pin' | 'skewer'; first: BoardCell; second: BoardCell }> =
    [];
  const dirs = getSliderDirs(slider.type);

  for (const [dr, dc] of dirs) {
    let nr = slider.row + dr;
    let nc = slider.col + dc;
    let first: BoardCell | null = null;
    let second: BoardCell | null = null;

    while (inBounds(nr, nc)) {
      const cell = grid[nr][nc];
      if (cell) {
        if (!first) {
          first = cell;
        } else {
          second = cell;
          break;
        }
      }
      nr += dr;
      nc += dc;
    }

    if (!first || !second) continue;
    if (first.color !== enemyColor || second.color !== enemyColor) continue;

    const firstVal = PIECE_VALUE[first.type];
    const secondVal = PIECE_VALUE[second.type];
    const sliderVal = PIECE_VALUE[slider.type];

    // Pin: lower-value piece screens a strictly higher-value piece (King, Queen, or Rook)
    if (
      secondVal > firstVal &&
      (second.type === 'k' || (secondVal >= 5 && first.type !== 'p'))
    ) {
      results.push({ motif: 'pin', first, second });
    }
    // Skewer: higher-value piece (King, Queen, or Rook) is attacked with valuable target behind it
    else if (
      firstVal > secondVal &&
      (first.type === 'k' || (firstVal >= 5 && secondVal >= 3 && sliderVal <= firstVal))
    ) {
      results.push({ motif: 'skewer', first, second });
    }
  }

  return results;
}

function detectDiscoveredAttack(
  gridBefore: (BoardCell | null)[][],
  gridAfter: (BoardCell | null)[][],
  fromRC: { row: number; col: number },
  moverColor: PieceColor,
): MotifDetail | null {
  const enemyColor = oppositeColor(moverColor);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const slider = gridAfter[r][c];
      if (!slider || slider.color !== moverColor) continue;
      if (slider.type !== 'b' && slider.type !== 'r' && slider.type !== 'q') continue;

      // Ensure this slider was already stationary before the move
      const prev = gridBefore[r][c];
      if (!prev || prev.color !== moverColor || prev.type !== slider.type) continue;

      const drTotal = fromRC.row - r;
      const dcTotal = fromRC.col - c;
      if (drTotal === 0 && dcTotal === 0) continue;

      const isOrtho = drTotal === 0 || dcTotal === 0;
      const isDiag = Math.abs(drTotal) === Math.abs(dcTotal);
      if (slider.type === 'r' && !isOrtho) continue;
      if (slider.type === 'b' && !isDiag) continue;
      if (slider.type === 'q' && !isOrtho && !isDiag) continue;

      const stepR = Math.sign(drTotal);
      const stepC = Math.sign(dcTotal);

      // Verify ray from slider to fromRC was clear before the move
      let cr = r + stepR;
      let cc = c + stepC;
      let reachedVacated = false;
      while (inBounds(cr, cc)) {
        if (cr === fromRC.row && cc === fromRC.col) {
          reachedVacated = true;
          break;
        }
        if (gridBefore[cr][cc] !== null) break;
        cr += stepR;
        cc += stepC;
      }
      if (!reachedVacated) continue;

      // Continue ray after the move from slider through vacated square to find newly exposed target
      cr = fromRC.row;
      cc = fromRC.col;
      while (inBounds(cr, cc)) {
        const hit = gridAfter[cr][cc];
        if (hit) {
          if (hit.color === enemyColor) {
            const enemyDefenders = getAttackersOf(gridAfter, hit.row, hit.col, enemyColor);
            const valuable =
              hit.type === 'k' ||
              PIECE_VALUE[hit.type] >= PIECE_VALUE[slider.type] ||
              (PIECE_VALUE[hit.type] >= 3 && enemyDefenders.length === 0);
            if (valuable) {
              return {
                motif: 'discoveredAttack',
                source: 'played',
                attackerSquare: slider.square,
                attackerPiece: slider.type,
                targetSquares: [hit.square],
                targetPieces: [hit.type],
              };
            }
          }
          break;
        }
        cr += stepR;
        cc += stepC;
      }
    }
  }

  return null;
}

/**
 * Determines whether a move is a genuine material sacrifice (excluding routine recaptures
 * and safe checks). Used both by GameReviewService before classification and by FactExtractor.
 */
export function detectSacrificeMove(
  fenBefore: string,
  playedUci: string,
  evalAfterForMoverCp: number,
): boolean {
  // A losing blunder is never a sound sacrifice
  if (evalAfterForMoverCp < -50) return false;
  const clean = playedUci.trim().toLowerCase();
  if (clean.length < 4) return false;

  try {
    const chess = new Chess(fenBefore);
    const moverColor = chess.turn() as PieceColor;
    const enemyColor = oppositeColor(moverColor);

    const move = chess.move({
      from: clean.slice(0, 2) as Square,
      to: clean.slice(2, 4) as Square,
      promotion: clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined,
    });
    if (!move) return false;

    const movedType = (move.promotion ?? move.piece) as ChessPieceType;
    const movedVal = PIECE_VALUE[movedType];
    const capturedVal = move.captured
      ? PIECE_VALUE[move.captured as ChessPieceType]
      : 0;

    // Must risk at least a minor piece (or higher) for strictly less captured material (gap >= 2)
    if (movedVal < 3) return false;
    if (movedVal - capturedVal < 2) return false;

    const gridAfter = buildGrid(chess);
    const toRC = sqToRC(move.to);
    const enemyAttackers = getAttackersOf(gridAfter, toRC.row, toRC.col, enemyColor);
    if (enemyAttackers.length === 0) return false;

    const friendlyDefenders = getAttackersOf(gridAfter, toRC.row, toRC.col, moverColor);

    // Check if the moved piece can be captured profitably by enemy
    const cheapestEnemyAttacker = Math.min(
      ...enemyAttackers.map((a) => PIECE_VALUE[a.type]),
    );
    const undefendedDrop = friendlyDefenders.length === 0;
    const lowerPieceAttack = cheapestEnemyAttacker < movedVal;
    const outnumbered = enemyAttackers.length > friendlyDefenders.length;

    // Also verify the opponent actually has a legal capture on `move.to`
    const legalReplies = chess.moves({ verbose: true });
    const canLegallyCapture = legalReplies.some((r) => r.to === move.to);
    if (!canLegallyCapture) return false;

    return undefendedDrop || lowerPieceAttack || outnumbered;
  } catch {
    return false;
  }
}

function analyzeSingleMoveGeometry(params: {
  fenBefore: string;
  uci: string;
  source: 'played' | 'missed';
  evalAfterForMoverCp: number;
  cpDeltaForMover: number;
  gamePhase: GamePhase;
}): {
  details: MotifDetail[];
  hangingEnemySquares: string[];
  hangingOwnSquares: string[];
  isSacrifice: boolean;
} {
  const { fenBefore, uci, source, evalAfterForMoverCp, cpDeltaForMover, gamePhase } =
    params;
  const details: MotifDetail[] = [];
  const hangingEnemySquares: string[] = [];
  const hangingOwnSquares: string[] = [];

  const clean = uci.trim().toLowerCase();
  if (clean.length < 4) {
    return { details, hangingEnemySquares, hangingOwnSquares, isSacrifice: false };
  }

  let chessBefore: Chess;
  let chessAfter: Chess;
  let moveObj;
  try {
    chessBefore = new Chess(fenBefore);
    chessAfter = new Chess(fenBefore);
    moveObj = chessAfter.move({
      from: clean.slice(0, 2) as Square,
      to: clean.slice(2, 4) as Square,
      promotion: clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined,
    });
    if (!moveObj) {
      return { details, hangingEnemySquares, hangingOwnSquares, isSacrifice: false };
    }
  } catch {
    return { details, hangingEnemySquares, hangingOwnSquares, isSacrifice: false };
  }

  const moverColor = moveObj.color as PieceColor;
  const enemyColor = oppositeColor(moverColor);
  const gridBefore = buildGrid(chessBefore);
  const gridAfter = buildGrid(chessAfter);
  const fromRC = sqToRC(moveObj.from);
  const toRC = sqToRC(moveObj.to);
  const movedCell = gridAfter[toRC.row][toRC.col];

  // 1. Fork detection on the moved piece
  if (movedCell) {
    const attackedCoords = getAttackedCoords(gridAfter, movedCell);
    const forkTargets: BoardCell[] = [];
    for (const coord of attackedCoords) {
      const target = gridAfter[coord.row][coord.col];
      if (!target || target.color !== enemyColor) continue;
      if (target.type === 'p') continue;
      const targetVal = PIECE_VALUE[target.type];
      const moverVal = PIECE_VALUE[movedCell.type];
      const defenders = getAttackersOf(gridAfter, target.row, target.col, enemyColor);
      if (
        target.type === 'k' ||
        targetVal > moverVal ||
        (targetVal >= 3 && defenders.length === 0)
      ) {
        forkTargets.push(target);
      }
    }
    if (forkTargets.length >= 2) {
      details.push({
        motif: 'fork',
        source,
        attackerSquare: movedCell.square,
        attackerPiece: movedCell.type,
        targetSquares: forkTargets.map((t) => t.square),
        targetPieces: forkTargets.map((t) => t.type),
      });
    }

    // 2. Pin & Skewer detection on the moved slider
    if (movedCell.type === 'b' || movedCell.type === 'r' || movedCell.type === 'q') {
      const rays = detectPinOrSkewerForSlider(gridAfter, movedCell, enemyColor);
      for (const hit of rays) {
        details.push({
          motif: hit.motif,
          source,
          attackerSquare: movedCell.square,
          attackerPiece: movedCell.type,
          targetSquares: [hit.first.square, hit.second.square],
          targetPieces: [hit.first.type, hit.second.type],
        });
      }
    }
  }

  // 3. Discovered attack detection
  const discovered = detectDiscoveredAttack(gridBefore, gridAfter, fromRC, moverColor);
  if (discovered) {
    details.push({ ...discovered, source });
  }

  // 4. Hanging pieces detection (both enemy hanging targets & own hanging pieces)
  const enemyHangingCells: BoardCell[] = [];
  const ownHangingCells: BoardCell[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = gridAfter[r][c];
      if (!cell || cell.type === 'k' || cell.type === 'p') continue;

      if (cell.color === enemyColor) {
        const attackers = getAttackersOf(gridAfter, r, c, moverColor);
        const defenders = getAttackersOf(gridAfter, r, c, enemyColor);
        if (attackers.length > 0 && defenders.length === 0) {
          enemyHangingCells.push(cell);
          hangingEnemySquares.push(cell.square);
        }
      } else if (cell.color === moverColor) {
        const attackers = getAttackersOf(gridAfter, r, c, enemyColor);
        const defenders = getAttackersOf(gridAfter, r, c, moverColor);
        const cheapestEnemy =
          attackers.length > 0
            ? Math.min(...attackers.map((a) => PIECE_VALUE[a.type]))
            : Infinity;
        if (
          attackers.length > 0 &&
          (defenders.length === 0 || cheapestEnemy < PIECE_VALUE[cell.type])
        ) {
          ownHangingCells.push(cell);
          hangingOwnSquares.push(cell.square);
        }
      }
    }
  }

  // Check if move captured an undefended enemy piece (on gridBefore)
  const capturedUndefended =
    moveObj.captured &&
    moveObj.captured !== 'p' &&
    getAttackersOf(gridBefore, toRC.row, toRC.col, enemyColor).length === 0;

  if (source === 'played') {
    if (ownHangingCells.length > 0 && cpDeltaForMover <= -100) {
      details.push({
        motif: 'hangingPiece',
        source: 'played',
        targetSquares: ownHangingCells.map((c) => c.square),
        targetPieces: ownHangingCells.map((c) => c.type),
      });
    } else if (capturedUndefended && moveObj.captured) {
      details.push({
        motif: 'hangingPiece',
        source: 'played',
        attackerSquare: moveObj.to,
        attackerPiece: moveObj.piece as ChessPieceType,
        targetSquares: [moveObj.to],
        targetPieces: [moveObj.captured as ChessPieceType],
      });
    } else if (enemyHangingCells.length > 0 && cpDeltaForMover >= -40) {
      details.push({
        motif: 'hangingPiece',
        source: 'played',
        attackerSquare: moveObj.to,
        attackerPiece: moveObj.piece as ChessPieceType,
        targetSquares: enemyHangingCells.map((c) => c.square),
        targetPieces: enemyHangingCells.map((c) => c.type),
      });
    }
  } else {
    // Missed best move: did it win a hanging piece?
    if (capturedUndefended && moveObj.captured) {
      details.push({
        motif: 'hangingPiece',
        source: 'missed',
        attackerSquare: moveObj.to,
        attackerPiece: moveObj.piece as ChessPieceType,
        targetSquares: [moveObj.to],
        targetPieces: [moveObj.captured as ChessPieceType],
      });
    } else if (enemyHangingCells.length > 0) {
      details.push({
        motif: 'hangingPiece',
        source: 'missed',
        attackerSquare: moveObj.to,
        attackerPiece: moveObj.piece as ChessPieceType,
        targetSquares: enemyHangingCells.map((c) => c.square),
        targetPieces: enemyHangingCells.map((c) => c.type),
      });
    }
  }

  // 5. Mate threat & Back-rank detection
  const isMateNow = chessAfter.isCheckmate();
  const hasMateInOne =
    isMateNow ||
    evalAfterForMoverCp >= 9000 ||
    hasImmediateMateThreat(chessAfter.fen(), moverColor);

  if (hasMateInOne) {
    const enemyKingBack = isKingTrappedOnBackRank(gridAfter, enemyColor);
    details.push({
      motif: 'mateThreat',
      source,
      attackerSquare: moveObj.to,
      attackerPiece: (moveObj.promotion ?? moveObj.piece) as ChessPieceType,
      targetSquares: enemyKingBack.kingSquare ? [enemyKingBack.kingSquare] : [],
      targetPieces: ['k'],
    });

    const backRankIdx = enemyColor === 'w' ? 7 : 0;
    const isHeavyPieceOnBackRank =
      (moveObj.piece === 'r' || moveObj.piece === 'q' || moveObj.promotion === 'r' || moveObj.promotion === 'q') &&
      (toRC.row === backRankIdx || enemyKingBack.trapped);
    if (enemyKingBack.trapped && isHeavyPieceOnBackRank) {
      details.push({
        motif: 'backRank',
        source,
        attackerSquare: moveObj.to,
        attackerPiece: (moveObj.promotion ?? moveObj.piece) as ChessPieceType,
        targetSquares: enemyKingBack.kingSquare ? [enemyKingBack.kingSquare] : [],
        targetPieces: ['k'],
      });
    }
  } else {
    // Also detect back-rank checks on a trapped back-rank king
    const enemyKingBack = isKingTrappedOnBackRank(gridAfter, enemyColor);
    const backRankIdx = enemyColor === 'w' ? 7 : 0;
    if (
      enemyKingBack.trapped &&
      chessAfter.inCheck() &&
      toRC.row === backRankIdx &&
      (moveObj.piece === 'r' || moveObj.piece === 'q')
    ) {
      details.push({
        motif: 'backRank',
        source,
        attackerSquare: moveObj.to,
        attackerPiece: moveObj.piece as ChessPieceType,
        targetSquares: enemyKingBack.kingSquare ? [enemyKingBack.kingSquare] : [],
        targetPieces: ['k'],
      });
    }
  }

  // 6. Genuine sacrifice detection
  const isSacrifice = detectSacrificeMove(fenBefore, uci, evalAfterForMoverCp);
  if (isSacrifice) {
    details.push({
      motif: 'sacrifice',
      source,
      attackerSquare: moveObj.to,
      attackerPiece: (moveObj.promotion ?? moveObj.piece) as ChessPieceType,
      targetSquares: [moveObj.to],
      targetPieces: moveObj.captured ? [moveObj.captured as ChessPieceType] : [],
    });
  }

  // 7. King safety (castling or exposing king shield)
  const isCastle = moveObj.flags.includes('k') || moveObj.flags.includes('q');
  if (isCastle) {
    details.push({
      motif: 'kingSafety',
      source,
      attackerSquare: moveObj.to,
      attackerPiece: 'k',
      targetSquares: [moveObj.to],
      targetPieces: ['k'],
    });
  } else if (
    source === 'played' &&
    gamePhase !== 'endgame' &&
    cpDeltaForMover <= -120 &&
    moveObj.piece === 'p' &&
    (moveObj.from[0] === 'f' || moveObj.from[0] === 'g' || moveObj.from[0] === 'h')
  ) {
    details.push({
      motif: 'kingSafety',
      source: 'played',
      attackerSquare: moveObj.to,
      attackerPiece: 'p',
      targetSquares: [moveObj.from, moveObj.to],
      targetPieces: ['k'],
    });
  }

  // 8. Center control (opening/middlegame occupying or contesting d4/e4/d5/e5)
  if (
    gamePhase !== 'endgame' &&
    (moveObj.piece === 'p' || moveObj.piece === 'n' || moveObj.piece === 'b') &&
    cpDeltaForMover >= -40 &&
    movedCell
  ) {
    const occupiesCenter = CENTER_SQUARES.has(moveObj.to);
    const controlsCenter =
      occupiesCenter ||
      getAttackedCoords(gridAfter, movedCell).some((coord) =>
        CENTER_SQUARES.has(`${FILES[coord.col]}${8 - coord.row}`),
      );
    if (occupiesCenter || (gamePhase === 'opening' && controlsCenter)) {
      details.push({
        motif: 'centerControl',
        source,
        attackerSquare: moveObj.to,
        attackerPiece: movedCell.type,
        targetSquares: [moveObj.to],
        targetPieces: [],
      });
    }
  }

  return { details, hangingEnemySquares, hangingOwnSquares, isSacrifice };
}

function convertPvToSanAndMaterialDelta(
  fenBefore: string,
  pvUci: string[],
  moverColor: PieceColor,
): { pvSan: string[]; pvMaterialDelta: number } {
  const pvSan: string[] = [];
  if (pvUci.length === 0) {
    return { pvSan, pvMaterialDelta: 0 };
  }

  try {
    const sim = new Chess(fenBefore);
    const startGrid = buildGrid(sim);
    const enemyColor = oppositeColor(moverColor);
    const startDiff =
      computeMaterialFor(startGrid, moverColor) -
      computeMaterialFor(startGrid, enemyColor);

    for (const uci of pvUci.slice(0, 8)) {
      const clean = uci.trim().toLowerCase();
      if (clean.length < 4) break;
      const res = sim.move({
        from: clean.slice(0, 2) as Square,
        to: clean.slice(2, 4) as Square,
        promotion: clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined,
      });
      if (!res) break;
      pvSan.push(res.san);
    }

    const endGrid = buildGrid(sim);
    const endDiff =
      computeMaterialFor(endGrid, moverColor) -
      computeMaterialFor(endGrid, enemyColor);

    return { pvSan, pvMaterialDelta: endDiff - startDiff };
  } catch {
    return { pvSan, pvMaterialDelta: 0 };
  }
}

/**
 * Extracts deterministic tactical and positional facts for a single chess move.
 */
export function extractMoveFacts(input: MoveFactsInput): MoveFacts {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    bestUci,
    bestSan,
    pvUci = [],
    evalBeforeCp,
    evalAfterCp,
    quality,
    openingName,
  } = input;

  const chessBefore = new Chess(fenBefore);
  const moverColor = chessBefore.turn() as PieceColor;
  const cleanPlayed = playedUci.trim().toLowerCase();
  const fromSquare = cleanPlayed.slice(0, 2);
  const toSquare = cleanPlayed.slice(2, 4);

  let pieceMoved: ChessPieceType = 'p';
  let capturedPiece: ChessPieceType | null = null;
  let promotion: PromotionPiece | null = null;
  let castling: CastleSide | null = null;

  try {
    const replay = new Chess(fenBefore);
    const mv = replay.move({
      from: fromSquare as Square,
      to: toSquare as Square,
      promotion:
        cleanPlayed.length >= 5 ? (cleanPlayed[4] as PromotionPiece) : undefined,
    });
    if (mv) {
      pieceMoved = mv.piece as ChessPieceType;
      capturedPiece = mv.captured ? (mv.captured as ChessPieceType) : null;
      promotion = mv.promotion ? (mv.promotion as PromotionPiece) : null;
      if (mv.flags.includes('k')) castling = 'kingside';
      else if (mv.flags.includes('q')) castling = 'queenside';
    }
  } catch {
    // Fallback defaults retained if UCI is malformed
  }

  const chessAfter = new Chess(fenAfter);
  const gridAfter = buildGrid(chessAfter);
  const isCheck = chessAfter.inCheck();
  const isCheckmate = chessAfter.isCheckmate();
  const gamePhase = detectGamePhase(gridAfter, fenAfter, Boolean(openingName));

  const beforeForMover = moverColor === 'w' ? evalBeforeCp : -evalBeforeCp;
  const afterForMover = moverColor === 'w' ? evalAfterCp : -evalAfterCp;
  const cpDeltaForMover = afterForMover - beforeForMover;

  // Analyze motifs created by the played move
  const playedGeom = analyzeSingleMoveGeometry({
    fenBefore,
    uci: cleanPlayed,
    source: 'played',
    evalAfterForMoverCp: afterForMover,
    cpDeltaForMover,
    gamePhase,
  });

  // Resolve best move SAN & analyze motifs missed when played != best
  let resolvedBestSan: string | null = bestSan ?? null;
  const cleanBest = bestUci ? bestUci.trim().toLowerCase() : null;
  if (cleanBest && !resolvedBestSan) {
    try {
      const probe = new Chess(fenBefore);
      const bmv = probe.move({
        from: cleanBest.slice(0, 2) as Square,
        to: cleanBest.slice(2, 4) as Square,
        promotion:
          cleanBest.length >= 5 ? (cleanBest[4] as PromotionPiece) : undefined,
      });
      if (bmv) resolvedBestSan = bmv.san;
    } catch {
      resolvedBestSan = null;
    }
  }

  const allDetails: MotifDetail[] = [...playedGeom.details];
  const missedMotifsSet = new Set<TacticalMotif>();

  if (cleanBest && cleanBest !== cleanPlayed) {
    const missedGeom = analyzeSingleMoveGeometry({
      fenBefore,
      uci: cleanBest,
      source: 'missed',
      evalAfterForMoverCp: beforeForMover,
      cpDeltaForMover: 0,
      gamePhase,
    });
    for (const d of missedGeom.details) {
      // Only include meaningful tactical missed motifs (skip noisy positional tags on best move)
      if (d.motif !== 'centerControl') {
        allDetails.push(d);
        missedMotifsSet.add(d.motif);
      }
    }
    // If mover had forced mate before and no longer has forced mate after -> missed mateThreat
    if (beforeForMover >= 9000 && afterForMover < 9000) {
      missedMotifsSet.add('mateThreat');
      if (!allDetails.some((d) => d.source === 'missed' && d.motif === 'mateThreat')) {
        allDetails.push({
          motif: 'mateThreat',
          source: 'missed',
          attackerSquare: cleanBest.slice(2, 4),
          targetSquares: [],
          targetPieces: ['k'],
        });
      }
    }
  }

  const playedMotifs = Array.from(
    new Set(playedGeom.details.map((d) => d.motif)),
  );
  const missedMotifs = Array.from(missedMotifsSet);

  const { pvSan, pvMaterialDelta } = convertPvToSanAndMaterialDelta(
    fenBefore,
    pvUci,
    moverColor,
  );

  return {
    moverColor,
    fromSquare,
    toSquare,
    playedUci: cleanPlayed,
    playedSan,
    bestUci: cleanBest,
    bestSan: resolvedBestSan,
    pvUci: [...pvUci],
    pvSan,
    pieceMoved,
    capturedPiece,
    promotion,
    castling,
    isCheck,
    isCheckmate,
    isSacrifice: playedGeom.isSacrifice,
    gamePhase,
    evalBeforeCp,
    evalAfterCp,
    cpDeltaForMover,
    pvMaterialDelta,
    quality,
    openingName: openingName ?? null,
    motifs: playedMotifs,
    missedMotifs,
    motifDetails: allDetails,
    hangingEnemySquares: playedGeom.hangingEnemySquares,
    hangingOwnSquares: playedGeom.hangingOwnSquares,
  };
}
