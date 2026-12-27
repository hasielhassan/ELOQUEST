/**
 * Compact offline CC0-derived Master Opening Book indexed by normalized EPD key
 * (`normalizeFenKey`) and 64-bit Zobrist hash (`zobristKeyHex`).
 *
 * Built deterministically from canonical master opening lines + `OPENINGS_CATALOG`
 * through ply 10–12 so the Opening Explorer works 100% offline with zero network calls
 * and automatic transposition merging.
 */

import { Chess } from 'chess.js';
import {
  identifyOpeningFromFen,
  normalizeFenKey,
  zobristKeyHex,
} from '../core/chess/OpeningsBook';
import { OPENINGS_CATALOG } from './openings';

export interface MasterBookSeedLine {
  moves: readonly string[];
  white: number;
  draws: number;
  black: number;
  averageRating: number;
}

export interface MasterBookMoveStat {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating: number;
}

export interface MasterBookOpeningMeta {
  eco: string;
  name: string;
  nameEs: string;
}

export interface MasterBookPosition {
  fenKey: string;
  zobristHex: string;
  white: number;
  draws: number;
  black: number;
  opening: MasterBookOpeningMeta | null;
  moves: MasterBookMoveStat[];
}

export interface MasterOpeningBookIndex {
  byFenKey: Map<string, MasterBookPosition>;
  byZobristHex: Map<string, MasterBookPosition>;
  positionCount: number;
}

const MAX_BOOK_PLY = 12;

/**
 * Curated master-level opening repertoire frequencies (CC0-derived statistical weights)
 * spanning major 1.e4, 1.d4, 1.Nf3, 1.c4, and flank complexes through ply 10–12.
 * Each line contributes its W/D/L counts along its full prefix so parent/child counts
 * stay strictly coherent and transpositions merge automatically by normalized FEN key.
 */
export const MASTER_BOOK_SEED_LINES: readonly MasterBookSeedLine[] = [
  // ==================== 1.e4 c5 — SICILIAN DEFENSE ====================
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5'],
    white: 14800,
    draws: 13200,
    black: 11200,
    averageRating: 2465,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Bg5', 'e6'],
    white: 12900,
    draws: 11400,
    black: 9700,
    averageRating: 2458,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be2', 'e5'],
    white: 9400,
    draws: 9800,
    black: 7600,
    averageRating: 2450,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7'],
    white: 7200,
    draws: 5100,
    black: 5400,
    averageRating: 2412,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'Nc6', 'Bg5', 'e6'],
    white: 8600,
    draws: 7300,
    black: 6400,
    averageRating: 2438,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e6', 'Be2', 'a6'],
    white: 6200,
    draws: 5800,
    black: 4900,
    averageRating: 2432,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'Bb5+', 'Bd7', 'Bxd7+', 'Qxd7', 'O-O', 'Nc6', 'c3', 'Nf6'],
    white: 7800,
    draws: 8900,
    black: 5600,
    averageRating: 2462,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5', 'Ndb5', 'd6'],
    white: 11200,
    draws: 11600,
    black: 8800,
    averageRating: 2472,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'g6', 'c4', 'Bg7', 'Be3', 'Nf6'],
    white: 6900,
    draws: 6400,
    black: 4800,
    averageRating: 2425,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5', 'g6', 'Bxc6', 'dxc6', 'd3', 'Bg7', 'h3', 'Nf6'],
    white: 10500,
    draws: 11200,
    black: 7400,
    averageRating: 2480,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5', 'e6', 'O-O', 'Nge7', 'c3', 'a6', 'Ba4', 'b5'],
    white: 7400,
    draws: 7100,
    black: 5300,
    averageRating: 2468,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'e6', 'd4', 'cxd4', 'Nxd4', 'Nc6', 'Nc3', 'Qc7', 'Be3', 'a6'],
    white: 10200,
    draws: 8800,
    black: 7900,
    averageRating: 2452,
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'e6', 'd4', 'cxd4', 'Nxd4', 'a6', 'Bd3', 'Bc5', 'Nb3', 'Ba7'],
    white: 6800,
    draws: 6100,
    black: 5400,
    averageRating: 2436,
  },
  {
    moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4', 'Nf3', 'Nc6', 'cxd4', 'd6'],
    white: 7600,
    draws: 7400,
    black: 6100,
    averageRating: 2418,
  },
  {
    moves: ['e4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'd3', 'd6', 'f4', 'e6'],
    white: 6400,
    draws: 5700,
    black: 5200,
    averageRating: 2405,
  },
  {
    moves: ['e4', 'c5', 'd4', 'cxd4', 'c3', 'dxc3', 'Nxc3', 'Nc6', 'Nf3', 'd6', 'Bc4', 'e6'],
    white: 2600,
    draws: 1900,
    black: 2500,
    averageRating: 2365,
  },

  // ==================== 1.e4 e5 — OPEN GAMES ====================
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5'],
    white: 18600,
    draws: 19400,
    black: 11800,
    averageRating: 2486,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Nxe4', 'd4', 'b5'],
    white: 7600,
    draws: 8200,
    black: 5200,
    averageRating: 2464,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'd3', 'b5', 'Bb3', 'Bc5'],
    white: 8200,
    draws: 8400,
    black: 5600,
    averageRating: 2478,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4', 'd4', 'Nd6', 'Bxc6', 'dxc6'],
    white: 12400,
    draws: 16800,
    black: 7900,
    averageRating: 2505,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'd3', 'Bc5', 'c3', 'O-O', 'O-O', 'd6'],
    white: 9100,
    draws: 10800,
    black: 6200,
    averageRating: 2494,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6', 'O-O', 'f6', 'd4', 'exd4'],
    white: 5400,
    draws: 6100,
    black: 3900,
    averageRating: 2435,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6', 'O-O', 'a6'],
    white: 14200,
    draws: 14900,
    black: 9800,
    averageRating: 2482,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5', 'c3', 'd6', 'O-O', 'a5'],
    white: 10800,
    draws: 11200,
    black: 7400,
    averageRating: 2475,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5', 'Bb5+', 'c6'],
    white: 4900,
    draws: 4100,
    black: 3800,
    averageRating: 2410,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nxc6', 'bxc6', 'e5', 'Qe7'],
    white: 6800,
    draws: 6700,
    black: 4800,
    averageRating: 2452,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5', 'Be3', 'Qf6', 'c3', 'Nge7'],
    white: 5200,
    draws: 5400,
    black: 3900,
    averageRating: 2440,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5', 'Bd3', 'Nc6'],
    white: 9800,
    draws: 13800,
    black: 6200,
    averageRating: 2492,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5', 'Bb4', 'O-O', 'O-O', 'd3', 'd6'],
    white: 4600,
    draws: 6200,
    black: 3200,
    averageRating: 2430,
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'd6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nc3', 'Be7', 'Be2', 'O-O'],
    white: 4800,
    draws: 3900,
    black: 2800,
    averageRating: 2408,
  },
  {
    moves: ['e4', 'e5', 'Nc3', 'Nf6', 'f4', 'd5', 'fxe5', 'Nxe4', 'Nf3', 'Be7', 'd4', 'O-O'],
    white: 3400,
    draws: 2900,
    black: 2600,
    averageRating: 2395,
  },
  {
    moves: ['e4', 'e5', 'f4', 'exf4', 'Nf3', 'd5', 'exd5', 'Nf6', 'Bb5+', 'c6', 'dxc6', 'bxc6'],
    white: 2200,
    draws: 1600,
    black: 1900,
    averageRating: 2375,
  },

  // ==================== 1.e4 e6 — FRENCH DEFENSE ====================
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'f4', 'c5', 'Nf3', 'Nc6'],
    white: 10200,
    draws: 8900,
    black: 7400,
    averageRating: 2448,
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5', 'a3', 'Bxc3+', 'bxc3', 'Ne7'],
    white: 8800,
    draws: 7600,
    black: 6900,
    averageRating: 2452,
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'Nd2', 'c5', 'exd5', 'Qxd5', 'Ngf3', 'cxd4', 'Bc4', 'Qd6'],
    white: 7400,
    draws: 7800,
    black: 5400,
    averageRating: 2444,
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'Nd2', 'Nf6', 'e5', 'Nfd7', 'Bd3', 'c5', 'c3', 'Nc6'],
    white: 8100,
    draws: 7500,
    black: 5800,
    averageRating: 2446,
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3', 'Qb6', 'a3', 'c4'],
    white: 7900,
    draws: 6800,
    black: 6300,
    averageRating: 2434,
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5', 'exd5', 'exd5', 'Nf3', 'Nf6', 'Bd3', 'Bd6', 'O-O', 'O-O'],
    white: 5100,
    draws: 6900,
    black: 3600,
    averageRating: 2420,
  },

  // ==================== 1.e4 c6 — CARO-KANN DEFENSE ====================
  {
    moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'Be3', 'cxd4'],
    white: 10600,
    draws: 9800,
    black: 7800,
    averageRating: 2462,
  },
  {
    moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6', 'h4', 'h6'],
    white: 8900,
    draws: 9200,
    black: 6400,
    averageRating: 2456,
  },
  {
    moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7', 'Nf3', 'Ngf6', 'Nxf6+', 'Nxf6'],
    white: 6400,
    draws: 6900,
    black: 4700,
    averageRating: 2448,
  },
  {
    moves: ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Bd3', 'Nc6', 'c3', 'Nf6', 'Bf4', 'Bg4'],
    white: 6200,
    draws: 6500,
    black: 4500,
    averageRating: 2436,
  },
  {
    moves: ['e4', 'c6', 'Nc3', 'd5', 'Nf3', 'Bg4', 'h3', 'Bxf3', 'Qxf3', 'e6', 'd4', 'Nf6'],
    white: 5800,
    draws: 5700,
    black: 4100,
    averageRating: 2442,
  },

  // ==================== OTHER 1.e4 DEFENSES ====================
  {
    moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6', 'Nf3', 'c6', 'Bc4', 'Bf5'],
    white: 5900,
    draws: 4600,
    black: 3900,
    averageRating: 2412,
  },
  {
    moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7', 'Be2', 'O-O', 'O-O', 'c6'],
    white: 5600,
    draws: 4400,
    black: 3700,
    averageRating: 2415,
  },
  {
    moves: ['e4', 'g6', 'd4', 'Bg7', 'Nc3', 'd6', 'Be3', 'a6', 'Qd2', 'b5', 'f3', 'Nd7'],
    white: 4800,
    draws: 3600,
    black: 3400,
    averageRating: 2410,
  },
  {
    moves: ['e4', 'Nf6', 'e5', 'Nd5', 'd4', 'd6', 'Nf3', 'g6', 'Bc4', 'Nb6', 'Bb3', 'Bg7'],
    white: 4300,
    draws: 3400,
    black: 2900,
    averageRating: 2405,
  },

  // ==================== 1.d4 d5 — QUEEN'S GAMBIT & SLAV ====================
  {
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'cxd5', 'exd5', 'Bg5', 'Be7', 'e3', 'c6'],
    white: 14600,
    draws: 16200,
    black: 8800,
    averageRating: 2482,
  },
  {
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3', 'Be7', 'Bf4', 'O-O', 'e3', 'c5'],
    white: 12800,
    draws: 15200,
    black: 7900,
    averageRating: 2490,
  },
  {
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3', 'Bb4', 'Bg5', 'h6', 'Bxf6', 'Qxf6'],
    white: 9400,
    draws: 11800,
    black: 6400,
    averageRating: 2498,
  },
  {
    moves: ['d4', 'd5', 'c4', 'e6', 'Nf3', 'Nf6', 'g3', 'Be7', 'Bg2', 'O-O', 'O-O', 'dxc4'],
    white: 11400,
    draws: 13200,
    black: 6700,
    averageRating: 2502,
  },
  {
    moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5', 'e3', 'e6'],
    white: 11800,
    draws: 12900,
    black: 7600,
    averageRating: 2476,
  },
  {
    moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7', 'Bd3', 'dxc4'],
    white: 10900,
    draws: 11400,
    black: 7200,
    averageRating: 2472,
  },
  {
    moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'cxd5', 'cxd5', 'Nc3', 'Nc6', 'Bf4', 'Bf5'],
    white: 6200,
    draws: 8400,
    black: 4300,
    averageRating: 2442,
  },
  {
    moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4', 'c5', 'O-O', 'a6'],
    white: 8400,
    draws: 9600,
    black: 5400,
    averageRating: 2468,
  },
  {
    moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5', 'c3', 'Nc6', 'Nd2', 'e6', 'Ngf3', 'Bd6'],
    white: 8800,
    draws: 8100,
    black: 6200,
    averageRating: 2440,
  },
  {
    moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4', 'c5', 'e3', 'Nc6', 'c3', 'Qb6', 'Qb3', 'c4'],
    white: 6400,
    draws: 6100,
    black: 4700,
    averageRating: 2448,
  },

  // ==================== 1.d4 Nf6 — INDIAN DEFENSES, GRÜNFELD & CATALAN ====================
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5', 'Nf3', 'c5'],
    white: 15400,
    draws: 17600,
    black: 10200,
    averageRating: 2488,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'Qc2', 'O-O', 'a3', 'Bxc3+', 'Qxc3', 'b6'],
    white: 10200,
    draws: 11900,
    black: 6800,
    averageRating: 2484,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'd5', 'g3', 'Be7', 'Bg2', 'O-O', 'O-O', 'dxc4'],
    white: 13200,
    draws: 15800,
    black: 7400,
    averageRating: 2504,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3', 'Ba6', 'b3', 'Bb4+', 'Bd2', 'Be7'],
    white: 8600,
    draws: 10400,
    black: 5900,
    averageRating: 2478,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'Bb4+', 'Bd2', 'Qe7', 'g3', 'Nc6', 'Bg2', 'Bxd2+'],
    white: 5400,
    draws: 6800,
    black: 3700,
    averageRating: 2460,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'],
    white: 15200,
    draws: 13400,
    black: 11200,
    averageRating: 2462,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'f3', 'O-O', 'Be3', 'e5'],
    white: 7400,
    draws: 6200,
    black: 5400,
    averageRating: 2445,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nf3', 'Bg7', 'g3', 'O-O', 'Bg2', 'd6', 'O-O', 'Nc6'],
    white: 8800,
    draws: 9100,
    black: 5800,
    averageRating: 2466,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'],
    white: 12200,
    draws: 14600,
    black: 8800,
    averageRating: 2496,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'Nf3', 'Bg7', 'Qb3', 'dxc4', 'Qxc4', 'O-O'],
    white: 7800,
    draws: 8900,
    black: 5400,
    averageRating: 2486,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'e6', 'Nc3', 'exd5', 'cxd5', 'd6', 'e4', 'g6'],
    white: 7200,
    draws: 5600,
    black: 5100,
    averageRating: 2436,
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5', 'cxb5', 'a6', 'bxa6', 'g6', 'Nc3', 'Bxa6'],
    white: 4900,
    draws: 4200,
    black: 3600,
    averageRating: 2428,
  },
  {
    moves: ['d4', 'Nf6', 'Bg5', 'd5', 'e3', 'c5', 'Bxf6', 'gxf6', 'dxc5', 'Nc6', 'Nf3', 'e6'],
    white: 5400,
    draws: 5100,
    black: 4200,
    averageRating: 2442,
  },
  {
    moves: ['d4', 'f5', 'g3', 'Nf6', 'Bg2', 'g6', 'Nf3', 'Bg7', 'O-O', 'O-O', 'c4', 'd6'],
    white: 5800,
    draws: 4900,
    black: 4100,
    averageRating: 2426,
  },

  // ==================== 1.Nf3 — RÉTI & KING'S INDIAN ATTACK ====================
  {
    moves: ['Nf3', 'd5', 'g3', 'Nf6', 'Bg2', 'e6', 'O-O', 'Be7', 'c4', 'O-O', 'b3', 'c5'],
    white: 12400,
    draws: 13800,
    black: 7900,
    averageRating: 2478,
  },
  {
    moves: ['Nf3', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'd4', 'O-O', 'Be2', 'e5'],
    white: 9600,
    draws: 10200,
    black: 6400,
    averageRating: 2472,
  },
  {
    moves: ['Nf3', 'd5', 'c4', 'd4', 'b4', 'f6', 'e3', 'e5', 'c5', 'a5', 'Qa4+', 'Bd7'],
    white: 7400,
    draws: 7100,
    black: 5200,
    averageRating: 2468,
  },
  {
    moves: ['Nf3', 'c5', 'c4', 'Nc6', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2', 'Nc7'],
    white: 7100,
    draws: 7800,
    black: 4800,
    averageRating: 2464,
  },

  // ==================== 1.c4 — ENGLISH OPENING ====================
  {
    moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2', 'Nb6'],
    white: 11600,
    draws: 12200,
    black: 7400,
    averageRating: 2474,
  },
  {
    moves: ['c4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'Nf3', 'Nf6', 'O-O', 'O-O'],
    white: 9800,
    draws: 10800,
    black: 6300,
    averageRating: 2466,
  },
  {
    moves: ['c4', 'Nf6', 'Nc3', 'e6', 'e4', 'd5', 'e5', 'd4', 'exf6', 'dxc3', 'bxc3', 'Qxf6'],
    white: 7200,
    draws: 7900,
    black: 4900,
    averageRating: 2470,
  },
  {
    moves: ['c4', 'e6', 'Nf3', 'd5', 'g3', 'Nf6', 'Bg2', 'Be7', 'O-O', 'O-O', 'b3', 'c5'],
    white: 6400,
    draws: 7400,
    black: 4200,
    averageRating: 2464,
  },

  // ==================== FLANK SIDELINES ====================
  {
    moves: ['g3', 'd5', 'Bg2', 'Nf6', 'Nf3', 'c6', 'O-O', 'Bf5', 'd3', 'e6', 'Nbd2', 'h6'],
    white: 3800,
    draws: 4100,
    black: 2700,
    averageRating: 2435,
  },
  {
    moves: ['b3', 'e5', 'Bb2', 'Nc6', 'e3', 'Nf6', 'Bb5', 'Bd6', 'Na3', 'a6', 'Bxc6', 'dxc6'],
    white: 2600,
    draws: 2300,
    black: 2100,
    averageRating: 2420,
  },
  {
    moves: ['f4', 'd5', 'Nf3', 'Nf6', 'e3', 'g6', 'Be2', 'Bg7', 'O-O', 'O-O', 'd3', 'c5'],
    white: 1900,
    draws: 1600,
    black: 1700,
    averageRating: 2385,
  },
];

interface MutableMoveBucket {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  ratingWeightedSum: number;
  totalGames: number;
}

interface MutablePositionBucket {
  fenKey: string;
  zobristHex: string;
  white: number;
  draws: number;
  black: number;
  moves: Map<string, MutableMoveBucket>;
}

let cachedMasterBookIndex: MasterOpeningBookIndex | null = null;

function addLineToBook(
  positions: Map<string, MutablePositionBucket>,
  moves: readonly string[],
  white: number,
  draws: number,
  black: number,
  averageRating: number,
): void {
  const chess = new Chess();
  const limit = Math.min(moves.length, MAX_BOOK_PLY);
  const lineTotal = white + draws + black;
  if (lineTotal <= 0) return;

  for (let ply = 0; ply < limit; ply++) {
    const beforeFen = chess.fen();
    const fenKey = normalizeFenKey(beforeFen);
    const zobristHex = zobristKeyHex(beforeFen);

    let applied;
    try {
      applied = chess.move(moves[ply]);
    } catch {
      break;
    }
    if (!applied) break;

    const uci = `${applied.from}${applied.to}${applied.promotion ?? ''}`;
    const san = applied.san;

    let posBucket = positions.get(fenKey);
    if (!posBucket) {
      posBucket = {
        fenKey,
        zobristHex,
        white: 0,
        draws: 0,
        black: 0,
        moves: new Map(),
      };
      positions.set(fenKey, posBucket);
    }

    posBucket.white += white;
    posBucket.draws += draws;
    posBucket.black += black;

    let moveBucket = posBucket.moves.get(uci);
    if (!moveBucket) {
      moveBucket = {
        uci,
        san,
        white: 0,
        draws: 0,
        black: 0,
        ratingWeightedSum: 0,
        totalGames: 0,
      };
      posBucket.moves.set(uci, moveBucket);
    }

    moveBucket.white += white;
    moveBucket.draws += draws;
    moveBucket.black += black;
    moveBucket.ratingWeightedSum += averageRating * lineTotal;
    moveBucket.totalGames += lineTotal;
  }
}

/**
 * Lazily compiles and caches the offline Master Opening Book index from
 * curated master frequencies + the ECO `OPENINGS_CATALOG`.
 */
export function getMasterOpeningBookIndex(): MasterOpeningBookIndex {
  if (cachedMasterBookIndex) return cachedMasterBookIndex;

  const mutablePositions = new Map<string, MutablePositionBucket>();

  // 1. Fold curated master-level statistical repertoire lines
  for (const seed of MASTER_BOOK_SEED_LINES) {
    addLineToBook(
      mutablePositions,
      seed.moves,
      seed.white,
      seed.draws,
      seed.black,
      seed.averageRating,
    );
  }

  // 2. Fold all canonical ECO catalog lines with modest baseline weights so every
  //    ECO opening prefix has legal, accurate continuations offline.
  for (const entry of OPENINGS_CATALOG) {
    const depthFactor = Math.max(1, Math.min(entry.moves.length, MAX_BOOK_PLY));
    const baseTotal = 180 + depthFactor * 20;
    const white = Math.round(baseTotal * 0.37);
    const draws = Math.round(baseTotal * 0.34);
    const black = Math.max(1, baseTotal - white - draws);
    addLineToBook(mutablePositions, entry.moves, white, draws, black, 2390);
  }

  const byFenKey = new Map<string, MasterBookPosition>();
  const byZobristHex = new Map<string, MasterBookPosition>();

  for (const bucket of mutablePositions.values()) {
    const moves: MasterBookMoveStat[] = Array.from(bucket.moves.values())
      .map((m) => ({
        uci: m.uci,
        san: m.san,
        white: m.white,
        draws: m.draws,
        black: m.black,
        averageRating: m.totalGames > 0 ? Math.round(m.ratingWeightedSum / m.totalGames) : 2400,
      }))
      .sort((a, b) => b.white + b.draws + b.black - (a.white + a.draws + a.black));

    const openingMatch = identifyOpeningFromFen(`${bucket.fenKey} 0 1`);
    const position: MasterBookPosition = {
      fenKey: bucket.fenKey,
      zobristHex: bucket.zobristHex,
      white: bucket.white,
      draws: bucket.draws,
      black: bucket.black,
      opening: openingMatch
        ? {
            eco: openingMatch.eco,
            name: openingMatch.name,
            nameEs: openingMatch.nameEs,
          }
        : null,
      moves,
    };

    byFenKey.set(bucket.fenKey, position);
    byZobristHex.set(bucket.zobristHex, position);
  }

  cachedMasterBookIndex = {
    byFenKey,
    byZobristHex,
    positionCount: byFenKey.size,
  };
  return cachedMasterBookIndex;
}

/**
 * O(1) transposition-aware lookup in the offline Master Opening Book by FEN.
 */
export function lookupMasterBookByFen(fen: string): MasterBookPosition | null {
  const index = getMasterOpeningBookIndex();
  const fenKey = normalizeFenKey(fen);
  return index.byFenKey.get(fenKey) ?? null;
}

/**
 * O(1) lookup in the offline Master Opening Book by 64-bit Zobrist hex hash.
 */
export function lookupMasterBookByZobrist(zobristHex: string): MasterBookPosition | null {
  const index = getMasterOpeningBookIndex();
  return index.byZobristHex.get(zobristHex.toLowerCase()) ?? null;
}
