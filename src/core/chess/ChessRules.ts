import { Chess, type Move, type Square } from 'chess.js';
import type { PieceColor, PromotionPiece } from '../storage/types';

export interface LegalMoveInfo {
  from: string;
  to: string;
  san: string;
  uci: string;
  captured?: string;
  promotion?: string;
  isEnPassant: boolean;
  isCastle: boolean;
}

export interface GameStatus {
  over: boolean;
  type?:
    | 'checkmate'
    | 'stalemate'
    | 'threefold'
    | 'insufficient'
    | 'fifty_move'
    | 'draw';
  winner: PieceColor | null;
}

export interface MaterialBalance {
  whiteCaptured: string[];
  blackCaptured: string[];
  whiteAdvantage: number;
}

export const STARTING_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};

const START_COUNTS: Record<string, number> = {
  p: 8,
  n: 2,
  b: 2,
  r: 2,
  q: 1,
};

/**
 * Pure FIDE-compliant chess rules engine wrapping chess.js.
 * Keeps game logic completely decoupled from UI components.
 */
export class ChessRules {
  private game: Chess;

  constructor(fen: string = STARTING_FEN) {
    this.game = new Chess();
    if (fen && fen !== STARTING_FEN) {
      this.loadFen(fen);
    }
  }

  static fromPgn(pgn: string): ChessRules {
    const rules = new ChessRules();
    rules.loadPgn(pgn);
    return rules;
  }

  loadFen(fen: string): boolean {
    try {
      this.game.load(fen);
      return true;
    } catch {
      return false;
    }
  }

  loadPgn(pgn: string): boolean {
    try {
      this.game.loadPgn(pgn);
      return true;
    } catch {
      return false;
    }
  }

  clone(): ChessRules {
    const copy = new ChessRules();
    const pgn = this.game.pgn();
    if (pgn) {
      copy.loadPgn(pgn);
    } else {
      copy.loadFen(this.game.fen());
    }
    return copy;
  }

  fen(): string {
    return this.game.fen();
  }

  pgn(): string {
    return this.game.pgn();
  }

  turn(): PieceColor {
    return this.game.turn();
  }

  inCheck(): boolean {
    return this.game.inCheck();
  }

  /** Returns 8x8 matrix (rank 8 at index 0 -> rank 1 at index 7) of piece keys like 'wK', 'bP', or null. */
  getBoardMatrix(): (string | null)[][] {
    return this.game.board().map((row) =>
      row.map((sq) => (sq ? `${sq.color}${sq.type.toUpperCase()}` : null)),
    );
  }

  getPieceAt(square: string): string | null {
    const p = this.game.get(square as Square);
    return p ? `${p.color}${p.type.toUpperCase()}` : null;
  }

  findKingSquare(color: PieceColor): string | null {
    const board = this.game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell && cell.color === color && cell.type === 'k') {
          return cell.square;
        }
      }
    }
    return null;
  }

  getLegalMoves(fromSquare?: string): LegalMoveInfo[] {
    const raw = fromSquare
      ? this.game.moves({ square: fromSquare as Square, verbose: true })
      : this.game.moves({ verbose: true });
    return raw.map((m) => this.toMoveInfo(m));
  }

  isPromotionMove(from: string, to: string): boolean {
    const moves = this.game.moves({ square: from as Square, verbose: true });
    return moves.some((m) => m.to === to && Boolean(m.promotion));
  }

  makeMove(
    from: string,
    to: string,
    promotion?: PromotionPiece,
  ): LegalMoveInfo | null {
    try {
      const m = this.game.move({
        from: from as Square,
        to: to as Square,
        promotion,
      });
      return m ? this.toMoveInfo(m) : null;
    } catch {
      return null;
    }
  }

  makeUciMove(uci: string): LegalMoveInfo | null {
    const clean = uci.trim().toLowerCase();
    if (clean.length < 4) return null;
    const from = clean.slice(0, 2);
    const to = clean.slice(2, 4);
    const promo = clean.length >= 5 ? (clean[4] as PromotionPiece) : undefined;
    return this.makeMove(from, to, promo);
  }

  makeSanMove(san: string): LegalMoveInfo | null {
    try {
      const m = this.game.move(san);
      return m ? this.toMoveInfo(m) : null;
    } catch {
      return null;
    }
  }

  undo(): LegalMoveInfo | null {
    const m = this.game.undo();
    return m ? this.toMoveInfo(m) : null;
  }

  historyVerbose(): LegalMoveInfo[] {
    return this.game.history({ verbose: true }).map((m) => this.toMoveInfo(m));
  }

  /** Converts a UCI line (PV from Stockfish) into readable SAN moves starting from current FEN. */
  uciLineToSan(uciMoves: string[], maxMoves = 5): string[] {
    const sim = new Chess(this.game.fen());
    const sans: string[] = [];
    for (const uci of uciMoves.slice(0, maxMoves)) {
      if (uci.length < 4) break;
      try {
        const res = sim.move({
          from: uci.slice(0, 2) as Square,
          to: uci.slice(2, 4) as Square,
          promotion: uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined,
        });
        if (!res) break;
        sans.push(res.san);
      } catch {
        break;
      }
    }
    return sans;
  }

  getStatus(): GameStatus {
    if (!this.game.isGameOver()) {
      return { over: false, winner: null };
    }
    if (this.game.isCheckmate()) {
      return {
        over: true,
        type: 'checkmate',
        winner: this.game.turn() === 'w' ? 'b' : 'w',
      };
    }
    if (this.game.isStalemate()) {
      return { over: true, type: 'stalemate', winner: null };
    }
    if (this.game.isThreefoldRepetition()) {
      return { over: true, type: 'threefold', winner: null };
    }
    if (this.game.isInsufficientMaterial()) {
      return { over: true, type: 'insufficient', winner: null };
    }
    if (this.game.isDrawByFiftyMoves()) {
      return { over: true, type: 'fifty_move', winner: null };
    }
    return { over: true, type: 'draw', winner: null };
  }

  getMaterialBalance(): MaterialBalance {
    const present: Record<PieceColor, Record<string, number>> = {
      w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
      b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    };

    for (const row of this.game.board()) {
      for (const sq of row) {
        if (sq && sq.type !== 'k') {
          present[sq.color][sq.type] = (present[sq.color][sq.type] || 0) + 1;
        }
      }
    }

    const order = ['q', 'r', 'b', 'n', 'p'];
    const whiteCaptured: string[] = []; // black pieces captured by white
    const blackCaptured: string[] = []; // white pieces captured by black
    let whiteMat = 0;
    let blackMat = 0;

    for (const type of order) {
      whiteMat += present.w[type] * PIECE_VALUES[type];
      blackMat += present.b[type] * PIECE_VALUES[type];
      const missingBlack = Math.max(0, START_COUNTS[type] - present.b[type]);
      const missingWhite = Math.max(0, START_COUNTS[type] - present.w[type]);
      for (let i = 0; i < missingBlack; i++) whiteCaptured.push(type);
      for (let i = 0; i < missingWhite; i++) blackCaptured.push(type);
    }

    return {
      whiteCaptured,
      blackCaptured,
      whiteAdvantage: whiteMat - blackMat,
    };
  }

  private toMoveInfo(m: Move): LegalMoveInfo {
    const promo = m.promotion ? m.promotion : '';
    return {
      from: m.from,
      to: m.to,
      san: m.san,
      uci: `${m.from}${m.to}${promo}`,
      captured: m.captured,
      promotion: m.promotion,
      isEnPassant: m.flags.includes('e'),
      isCastle: m.flags.includes('k') || m.flags.includes('q'),
    };
  }
}

export function squareToCoords(square: string): { row: number; col: number } {
  const files = 'abcdefgh';
  return {
    row: 8 - parseInt(square[1], 10),
    col: files.indexOf(square[0]),
  };
}

export function coordsToSquare(row: number, col: number): string {
  const files = 'abcdefgh';
  return `${files[col]}${8 - row}`;
}
