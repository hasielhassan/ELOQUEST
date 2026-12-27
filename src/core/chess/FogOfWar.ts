/**
 * Pure shared Fog of War (Dark Chess) visibility, server-side FEN redaction,
 * and king-capture move rules helper.
 *
 * Shared between Cloudflare Worker (`worker/match-room.ts`) and browser UI (`ChessBoard.tsx`).
 * Zero DOM or Worker-runtime dependencies.
 */

import type { PieceColor, PromotionPiece } from '../storage/types';

export type FogPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export interface FogBoardPiece {
  color: PieceColor;
  type: FogPieceType;
}

export interface ParsedFogFen {
  board: Array<Array<FogBoardPiece | null>>;
  turn: PieceColor;
  castling: string;
  epSquare: string;
  halfmove: number;
  fullmove: number;
}

export interface FogMoveOption {
  from: string;
  to: string;
  uci: string;
  promotion?: PromotionPiece;
  capturesKing: boolean;
}

export interface FogMoveResult {
  valid: boolean;
  nextFen?: string;
  san?: string;
  capturedKing?: boolean;
  winner?: PieceColor;
}

export const EMPTY_FOG_BOARD_PLACEMENT = '8/8/8/8/8/8/8/8';

const FILES = 'abcdefgh';
const VALID_PIECE_CHARS = new Set(['p', 'n', 'b', 'r', 'q', 'k']);
const VALID_PROMOS = new Set<PromotionPiece>(['q', 'r', 'b', 'n']);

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

function toSquare(row: number, col: number): string {
  return `${FILES[col]}${8 - row}`;
}

function fromSquare(square: string): { row: number; col: number } | null {
  if (square.length !== 2) return null;
  const col = FILES.indexOf(square[0]);
  const rank = Number(square[1]);
  if (col < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return null;
  return { row: 8 - rank, col };
}

/**
 * Parses a standard 6-field FEN (or 4-field position FEN) without requiring both kings to exist,
 * so redacted Fog of War boards and post-king-capture boards parse reliably.
 */
export function parseFogFen(fen: string): ParsedFogFen | null {
  if (typeof fen !== 'string') return null;
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2) return null;

  const [placement, turnRaw, castlingRaw = '-', epRaw = '-', halfRaw = '0', fullRaw = '1'] = parts;
  if (turnRaw !== 'w' && turnRaw !== 'b') return null;

  const ranks = placement.split('/');
  if (ranks.length !== 8) return null;

  const board: Array<Array<FogBoardPiece | null>> = [];
  for (let r = 0; r < 8; r++) {
    const row: Array<FogBoardPiece | null> = [];
    const rankStr = ranks[r];
    for (let i = 0; i < rankStr.length; i++) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        const emptyCount = Number(ch);
        for (let k = 0; k < emptyCount; k++) {
          row.push(null);
        }
      } else {
        const lower = ch.toLowerCase();
        if (!VALID_PIECE_CHARS.has(lower)) return null;
        const color: PieceColor = ch === lower ? 'b' : 'w';
        row.push({ color, type: lower as FogPieceType });
      }
    }
    if (row.length !== 8) return null;
    board.push(row);
  }

  const castling =
    castlingRaw === '-'
      ? '-'
      : castlingRaw
          .split('')
          .filter((c) => c === 'K' || c === 'Q' || c === 'k' || c === 'q')
          .join('') || '-';

  const epSquare = epRaw !== '-' && fromSquare(epRaw) ? epRaw : '-';
  const halfmove = Number.isFinite(Number(halfRaw)) ? Math.max(0, Math.floor(Number(halfRaw))) : 0;
  const fullmove = Number.isFinite(Number(fullRaw)) ? Math.max(1, Math.floor(Number(fullRaw))) : 1;

  return {
    board,
    turn: turnRaw,
    castling,
    epSquare,
    halfmove,
    fullmove,
  };
}

/**
 * Serializes a parsed Fog of War board state back into a canonical 6-field FEN string.
 */
export function serializeFogFen(state: ParsedFogFen): string {
  const rankStrings: string[] = [];
  for (let r = 0; r < 8; r++) {
    let rankStr = '';
    let emptyRun = 0;
    for (let c = 0; c < 8; c++) {
      const cell = state.board[r][c];
      if (!cell) {
        emptyRun += 1;
      } else {
        if (emptyRun > 0) {
          rankStr += String(emptyRun);
          emptyRun = 0;
        }
        rankStr += cell.color === 'w' ? cell.type.toUpperCase() : cell.type;
      }
    }
    if (emptyRun > 0) {
      rankStr += String(emptyRun);
    }
    rankStrings.push(rankStr);
  }

  return `${rankStrings.join('/')} ${state.turn} ${state.castling || '-'} ${state.epSquare || '-'} ${state.halfmove} ${state.fullmove}`;
}

/**
 * Computes the exact set of algebraic squares visible to `viewerColor` in Fog of War (Dark Chess):
 * - All squares occupied by the viewer's own pieces
 * - Pawns: forward 1 square if empty, forward 2 from starting rank if both empty, plus diagonal attack/capture squares (and en passant pawn square when capturable)
 * - Knights: all in-bounds L-jump squares
 * - Bishops, Rooks, Queens: sliding rays up to and including the first blocking piece
 * - King: all 8 adjacent 1-square targets
 */
export function computeFogVisibleSquares(fen: string, viewerColor: PieceColor): Set<string> {
  const visible = new Set<string>();
  const parsed = parseFogFen(fen);
  if (!parsed) return visible;

  const { board, epSquare } = parsed;
  const epCoords = epSquare !== '-' ? fromSquare(epSquare) : null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== viewerColor) continue;

      visible.add(toSquare(r, c));

      if (piece.type === 'p') {
        const dr = viewerColor === 'w' ? -1 : 1;
        const startRow = viewerColor === 'w' ? 6 : 1;
        const oneRow = r + dr;

        if (inBounds(oneRow, c) && board[oneRow][c] === null) {
          visible.add(toSquare(oneRow, c));
          const twoRow = r + dr * 2;
          if (r === startRow && inBounds(twoRow, c) && board[twoRow][c] === null) {
            visible.add(toSquare(twoRow, c));
          }
        }

        for (const dc of [-1, 1]) {
          const capCol = c + dc;
          if (!inBounds(oneRow, capCol)) continue;
          visible.add(toSquare(oneRow, capCol));
          // If en passant capture is available on this diagonal, reveal the captured enemy pawn square too
          if (epCoords && epCoords.row === oneRow && epCoords.col === capCol) {
            visible.add(toSquare(r, capCol));
          }
        }
      } else if (piece.type === 'n') {
        for (const [dr, dc] of KNIGHT_OFFSETS) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc)) {
            visible.add(toSquare(nr, nc));
          }
        }
      } else if (piece.type === 'k') {
        for (const [dr, dc] of QUEEN_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc)) {
            visible.add(toSquare(nr, nc));
          }
        }
      } else {
        const dirs =
          piece.type === 'b'
            ? BISHOP_DIRS
            : piece.type === 'r'
              ? ROOK_DIRS
              : QUEEN_DIRS;

        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            visible.add(toSquare(nr, nc));
            if (board[nr][nc] !== null) {
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }
  }

  return visible;
}

/**
 * Redacts a FEN string server-side for `viewerColor` by removing every opponent piece
 * on non-visible squares, stripping opponent castling rights, and hiding invisible en passant squares.
 * Clients inspecting network frames or DOM cannot observe hidden opponent pieces.
 */
export function redactFenForFogOfWar(fen: string, viewerColor: PieceColor): string {
  const parsed = parseFogFen(fen);
  if (!parsed) {
    return `${EMPTY_FOG_BOARD_PLACEMENT} w - - 0 1`;
  }

  const visible = computeFogVisibleSquares(fen, viewerColor);
  const redactedBoard: Array<Array<FogBoardPiece | null>> = parsed.board.map((row, r) =>
    row.map((cell, c) => {
      if (!cell) return null;
      if (cell.color === viewerColor) return cell;
      return visible.has(toSquare(r, c)) ? cell : null;
    }),
  );

  // Strip opponent castling flags so hidden king/rook movement is never leaked
  const allowedFlags = viewerColor === 'w' ? new Set(['K', 'Q']) : new Set(['k', 'q']);
  const redactedCastling =
    parsed.castling === '-'
      ? '-'
      : parsed.castling
          .split('')
          .filter((ch) => allowedFlags.has(ch))
          .join('') || '-';

  const redactedEp =
    parsed.epSquare !== '-' && visible.has(parsed.epSquare) ? parsed.epSquare : '-';

  return serializeFogFen({
    board: redactedBoard,
    turn: parsed.turn,
    castling: redactedCastling,
    epSquare: redactedEp,
    halfmove: parsed.halfmove,
    fullmove: parsed.fullmove,
  });
}

/**
 * Produces a completely fogged empty board FEN for spectators during an active Fog of War match.
 */
export function redactFenForFogSpectator(fen: string): string {
  const parsed = parseFogFen(fen);
  const turn: PieceColor = parsed?.turn ?? 'w';
  const fullmove = parsed?.fullmove ?? 1;
  return `${EMPTY_FOG_BOARD_PLACEMENT} ${turn} - - 0 ${fullmove}`;
}

function generatePiecePseudoMoves(
  parsed: ParsedFogFen,
  r: number,
  c: number,
): FogMoveOption[] {
  const { board, castling, epSquare } = parsed;
  const piece = board[r][c];
  if (!piece) return [];

  const color = piece.color;
  const opp: PieceColor = color === 'w' ? 'b' : 'w';
  const origin = toSquare(r, c);
  const moves: FogMoveOption[] = [];

  const pushMove = (tr: number, tc: number, promo?: PromotionPiece) => {
    const target = board[tr][tc];
    const dest = toSquare(tr, tc);
    moves.push({
      from: origin,
      to: dest,
      uci: `${origin}${dest}${promo ?? ''}`,
      promotion: promo,
      capturesKing: Boolean(target && target.color === opp && target.type === 'k'),
    });
  };

  if (piece.type === 'p') {
    const dr = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promoRow = color === 'w' ? 0 : 7;
    const oneRow = r + dr;

    if (inBounds(oneRow, c) && board[oneRow][c] === null) {
      if (oneRow === promoRow) {
        for (const promo of VALID_PROMOS) pushMove(oneRow, c, promo);
      } else {
        pushMove(oneRow, c);
      }
      const twoRow = r + dr * 2;
      if (r === startRow && inBounds(twoRow, c) && board[twoRow][c] === null) {
        pushMove(twoRow, c);
      }
    }

    const epCoords = epSquare !== '-' ? fromSquare(epSquare) : null;
    for (const dc of [-1, 1]) {
      const capCol = c + dc;
      if (!inBounds(oneRow, capCol)) continue;
      const target = board[oneRow][capCol];
      if (target && target.color === opp) {
        if (oneRow === promoRow) {
          for (const promo of VALID_PROMOS) pushMove(oneRow, capCol, promo);
        } else {
          pushMove(oneRow, capCol);
        }
      } else if (
        epCoords &&
        epCoords.row === oneRow &&
        epCoords.col === capCol &&
        board[r][capCol]?.color === opp &&
        board[r][capCol]?.type === 'p'
      ) {
        pushMove(oneRow, capCol);
      }
    }
    return moves;
  }

  if (piece.type === 'n') {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.color === opp) {
        pushMove(nr, nc);
      }
    }
    return moves;
  }

  if (piece.type === 'k') {
    for (const [dr, dc] of QUEEN_DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.color === opp) {
        pushMove(nr, nc);
      }
    }

    // Standard castling when path is clear and castling rights are intact
    const homeRow = color === 'w' ? 7 : 0;
    if (r === homeRow && c === 4) {
      const ksFlag = color === 'w' ? 'K' : 'k';
      const qsFlag = color === 'w' ? 'Q' : 'q';
      if (
        castling.includes(ksFlag) &&
        board[homeRow][7]?.color === color &&
        board[homeRow][7]?.type === 'r' &&
        board[homeRow][5] === null &&
        board[homeRow][6] === null
      ) {
        pushMove(homeRow, 6);
      }
      if (
        castling.includes(qsFlag) &&
        board[homeRow][0]?.color === color &&
        board[homeRow][0]?.type === 'r' &&
        board[homeRow][1] === null &&
        board[homeRow][2] === null &&
        board[homeRow][3] === null
      ) {
        pushMove(homeRow, 2);
      }
    }
    return moves;
  }

  const dirs =
    piece.type === 'b'
      ? BISHOP_DIRS
      : piece.type === 'r'
        ? ROOK_DIRS
        : QUEEN_DIRS;

  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const target = board[nr][nc];
      if (!target) {
        pushMove(nr, nc);
      } else {
        if (target.color === opp) {
          pushMove(nr, nc);
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return moves;
}

/**
 * Lists all legal Fog of War moves for the active side (optionally filtered by `fromSq`).
 * In Fog of War, moving into check or leaving the king in check is permitted and capturing the enemy king wins immediately.
 */
export function getFogLegalMoves(fen: string, fromSq?: string): FogMoveOption[] {
  const parsed = parseFogFen(fen);
  if (!parsed) return [];

  if (fromSq) {
    const coords = fromSquare(fromSq.trim().toLowerCase());
    if (!coords) return [];
    const piece = parsed.board[coords.row][coords.col];
    if (!piece || piece.color !== parsed.turn) return [];
    return generatePiecePseudoMoves(parsed, coords.row, coords.col);
  }

  const allMoves: FogMoveOption[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (parsed.board[r][c]?.color === parsed.turn) {
        allMoves.push(...generatePiecePseudoMoves(parsed, r, c));
      }
    }
  }
  return allMoves;
}

function hasBothKings(board: Array<Array<FogBoardPiece | null>>): boolean {
  let hasWhiteKing = false;
  let hasBlackKing = false;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell?.type === 'k') {
        if (cell.color === 'w') hasWhiteKing = true;
        else hasBlackKing = true;
      }
    }
  }
  return hasWhiteKing && hasBlackKing;
}

function buildSan(
  parsed: ParsedFogFen,
  piece: FogBoardPiece,
  fromCoords: { row: number; col: number },
  fromSq: string,
  toSq: string,
  isCapture: boolean,
  isCastleKing: boolean,
  isCastleQueen: boolean,
  promo?: PromotionPiece,
): string {
  if (isCastleKing) return 'O-O';
  if (isCastleQueen) return 'O-O-O';

  if (piece.type === 'p') {
    const capturePrefix = isCapture ? `${fromSq[0]}x` : '';
    const promoSuffix = promo ? `=${promo.toUpperCase()}` : '';
    return `${capturePrefix}${toSq}${promoSuffix}`;
  }

  // Disambiguate if another piece of the same type & color can also move to `toSq`
  const ambiguousPeers: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (r === fromCoords.row && c === fromCoords.col) continue;
      const other = parsed.board[r][c];
      if (!other || other.color !== piece.color || other.type !== piece.type) continue;
      const peerMoves = generatePiecePseudoMoves(parsed, r, c);
      if (peerMoves.some((m) => m.to === toSq)) {
        ambiguousPeers.push({ row: r, col: c });
      }
    }
  }

  let disambig = '';
  if (ambiguousPeers.length > 0) {
    const sameFile = ambiguousPeers.some((p) => p.col === fromCoords.col);
    const sameRank = ambiguousPeers.some((p) => p.row === fromCoords.row);
    if (!sameFile) {
      disambig = fromSq[0];
    } else if (!sameRank) {
      disambig = fromSq[1];
    } else {
      disambig = fromSq;
    }
  }

  const pieceLetter = piece.type.toUpperCase();
  const captureMark = isCapture ? 'x' : '';
  return `${pieceLetter}${disambig}${captureMark}${toSq}`;
}

/**
 * Validates and applies a UCI move under Fog of War (Dark Chess) rules.
 * Supports moving into check, castling, en passant, promotions, and immediate victory by king capture.
 */
export function applyFogOfWarMove(fen: string, uci: string): FogMoveResult {
  const cleanUci = typeof uci === 'string' ? uci.trim().toLowerCase() : '';
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(cleanUci)) {
    return { valid: false };
  }

  const parsed = parseFogFen(fen);
  if (!parsed || !hasBothKings(parsed.board)) {
    return { valid: false };
  }

  const fromSq = cleanUci.slice(0, 2);
  const toSq = cleanUci.slice(2, 4);
  const promoChar = cleanUci.length === 5 ? (cleanUci[4] as PromotionPiece) : undefined;

  const fromCoords = fromSquare(fromSq);
  const toCoords = fromSquare(toSq);
  if (!fromCoords || !toCoords) {
    return { valid: false };
  }

  const movingPiece = parsed.board[fromCoords.row][fromCoords.col];
  if (!movingPiece || movingPiece.color !== parsed.turn) {
    return { valid: false };
  }

  const legalMoves = generatePiecePseudoMoves(parsed, fromCoords.row, fromCoords.col);
  const matched = legalMoves.find((m) => {
    if (m.to !== toSq) return false;
    if (m.promotion) {
      // If caller omitted promotion piece on a promotion move, default to queen
      const desiredPromo = promoChar ?? 'q';
      return m.promotion === desiredPromo;
    }
    return promoChar === undefined;
  });

  if (!matched) {
    return { valid: false };
  }

  const nextBoard = parsed.board.map((row) => row.slice());
  const targetBefore = nextBoard[toCoords.row][toCoords.col];
  const isEnPassant =
    movingPiece.type === 'p' &&
    parsed.epSquare !== '-' &&
    toSq === parsed.epSquare &&
    targetBefore === null;

  const isCastleKing =
    movingPiece.type === 'k' && fromCoords.col === 4 && toCoords.col === 6;
  const isCastleQueen =
    movingPiece.type === 'k' && fromCoords.col === 4 && toCoords.col === 2;

  const isCapture = Boolean(targetBefore) || isEnPassant;
  const capturedKing = Boolean(targetBefore && targetBefore.type === 'k');

  const san = buildSan(
    parsed,
    movingPiece,
    fromCoords,
    fromSq,
    toSq,
    isCapture,
    isCastleKing,
    isCastleQueen,
    matched.promotion,
  );

  // Move piece on board
  nextBoard[fromCoords.row][fromCoords.col] = null;
  nextBoard[toCoords.row][toCoords.col] = {
    color: movingPiece.color,
    type: matched.promotion ?? movingPiece.type,
  };

  if (isEnPassant) {
    nextBoard[fromCoords.row][toCoords.col] = null;
  } else if (isCastleKing) {
    nextBoard[fromCoords.row][5] = nextBoard[fromCoords.row][7];
    nextBoard[fromCoords.row][7] = null;
  } else if (isCastleQueen) {
    nextBoard[fromCoords.row][3] = nextBoard[fromCoords.row][0];
    nextBoard[fromCoords.row][0] = null;
  }

  // Update castling rights
  let nextCastling = parsed.castling === '-' ? '' : parsed.castling;
  if (movingPiece.type === 'k') {
    nextCastling =
      movingPiece.color === 'w'
        ? nextCastling.replace(/[KQ]/g, '')
        : nextCastling.replace(/[kq]/g, '');
  }
  const touchedSquares = [fromSq, toSq];
  for (const sq of touchedSquares) {
    if (sq === 'a1') nextCastling = nextCastling.replace('Q', '');
    if (sq === 'h1') nextCastling = nextCastling.replace('K', '');
    if (sq === 'a8') nextCastling = nextCastling.replace('q', '');
    if (sq === 'h8') nextCastling = nextCastling.replace('k', '');
  }
  if (!nextCastling) nextCastling = '-';

  // Update en passant square
  let nextEp = '-';
  if (movingPiece.type === 'p' && Math.abs(toCoords.row - fromCoords.row) === 2) {
    const skippedRow = (fromCoords.row + toCoords.row) / 2;
    nextEp = toSquare(skippedRow, fromCoords.col);
  }

  const nextHalfmove = movingPiece.type === 'p' || isCapture ? 0 : parsed.halfmove + 1;
  const nextFullmove = parsed.turn === 'b' ? parsed.fullmove + 1 : parsed.fullmove;
  const nextTurn: PieceColor = parsed.turn === 'w' ? 'b' : 'w';

  const nextFen = serializeFogFen({
    board: nextBoard,
    turn: nextTurn,
    castling: nextCastling,
    epSquare: nextEp,
    halfmove: nextHalfmove,
    fullmove: nextFullmove,
  });

  if (capturedKing) {
    return {
      valid: true,
      nextFen,
      san,
      capturedKing: true,
      winner: movingPiece.color,
    };
  }

  return {
    valid: true,
    nextFen,
    san,
    capturedKing: false,
  };
}
