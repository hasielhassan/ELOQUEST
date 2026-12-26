import { Chess } from 'chess.js';
import { normalizeFenKey } from '../../core/chess/OpeningsBook';
import type { PieceColor } from '../../core/storage/types';

export type OpeningBookSide = PieceColor | 'both';

export interface BotOpeningLine {
  name: string;
  side: OpeningBookSide;
  weight: number;
  /** Standard Algebraic Notation (SAN) sequence from the starting position. */
  moves: readonly string[];
}

export interface BotOpeningBook {
  id: string;
  label: string;
  lines: readonly BotOpeningLine[];
}

export const MAX_BOT_BOOK_PLIES = 12;

export const BOT_OPENING_BOOKS: Record<string, BotOpeningBook> = {
  'romantic-attack': {
    id: 'romantic-attack',
    label: 'Romantic Gambits & King Attacks',
    lines: [
      {
        name: "King's Gambit Accepted",
        side: 'w',
        weight: 4,
        moves: ['e4', 'e5', 'f4', 'exf4', 'Nf3', 'g5', 'Bc4', 'Bg7', 'O-O', 'd6', 'd4'],
      },
      {
        name: "King's Gambit Declined (Falkbeer)",
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'f4', 'd5', 'exd5', 'e4', 'd3', 'Nf6', 'Nc3', 'Bb4'],
      },
      {
        name: 'Evans Gambit',
        side: 'w',
        weight: 4,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3', 'Ba5', 'd4'],
      },
      {
        name: 'Scotch Gambit',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Bc4', 'Bc5', 'c3', 'Nf6', 'cxd4'],
      },
      {
        name: 'Vienna Gambit',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nc3', 'Nf6', 'f4', 'd5', 'fxe5', 'Nxe4', 'Nf3', 'Bc5'],
      },
      {
        name: 'Italian Fried Liver Setup',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5', 'Bb5+'],
      },
      {
        name: 'Grand Prix Attack vs Sicilian',
        side: 'w',
        weight: 3,
        moves: ['e4', 'c5', 'Nc3', 'Nc6', 'f4', 'g6', 'Nf3', 'Bg7', 'Bb5', 'Nd4', 'O-O'],
      },
      {
        name: 'Advance French Attack',
        side: 'w',
        weight: 2,
        moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3', 'Qb6', 'Bd3'],
      },
      {
        name: 'Sicilian Dragon Counterattack',
        side: 'b',
        weight: 4,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7'],
      },
      {
        name: 'Two Knights Counterattack',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5', 'O-O', 'd6', 'c3', 'a6'],
      },
      {
        name: "King's Indian Sharp Counterplay",
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'],
      },
      {
        name: 'Modern Benoni Counterplay',
        side: 'b',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'e6', 'Nc3', 'exd5', 'cxd5', 'd6', 'e4', 'g6'],
      },
      {
        name: 'Reverse Sicilian vs English',
        side: 'b',
        weight: 2,
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'Bb4', 'Bg2', 'O-O'],
      },
    ],
  },

  'salon-casual': {
    id: 'salon-casual',
    label: 'Salon & Parlor Openings',
    lines: [
      {
        name: 'Italian Giuoco Pianissimo',
        side: 'w',
        weight: 4,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6', 'Nc3', 'd6'],
      },
      {
        name: 'Center Game',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'd4', 'exd4', 'Qxd4', 'Nc6', 'Qe3', 'Nf6', 'Nc3', 'Bb4'],
      },
      {
        name: 'Danish Gambit',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'd4', 'exd4', 'c3', 'dxc3', 'Bc4', 'cxb2', 'Bxb2', 'd6'],
      },
      {
        name: 'Four Knights Italian',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bc4', 'Bc5', 'd3', 'd6'],
      },
      {
        name: 'Colle System',
        side: 'w',
        weight: 2,
        moves: ['d4', 'd5', 'Nf3', 'Nf6', 'e3', 'e6', 'Bd3', 'c5', 'c3', 'Nc6'],
      },
      {
        name: 'Closed Sicilian Parlor Setup',
        side: 'w',
        weight: 2,
        moves: ['e4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'd3', 'd6'],
      },
      {
        name: 'Philidor Defense',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'd6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nc3', 'Be7'],
      },
      {
        name: 'Scandinavian Defense',
        side: 'b',
        weight: 4,
        moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6', 'Nf3', 'Bf5'],
      },
      {
        name: 'Italian Symmetrical Defense',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4'],
      },
      {
        name: "Queen's Gambit Accepted Casual",
        side: 'b',
        weight: 3,
        moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4', 'c5'],
      },
      {
        name: 'Slav Parlor Setup',
        side: 'b',
        weight: 2,
        moves: ['d4', 'd5', 'c4', 'c6', 'Nc3', 'Nf6', 'Nf3', 'e6', 'e3', 'Nbd7'],
      },
      {
        name: 'Symmetrical English Parlor',
        side: 'b',
        weight: 2,
        moves: ['c4', 'c5', 'Nc3', 'Nc6', 'Nf3', 'Nf6', 'g3', 'g6', 'Bg2', 'Bg7'],
      },
    ],
  },

  'classical-solid': {
    id: 'classical-solid',
    label: 'Classical Principled Repertoire',
    lines: [
      {
        name: 'Ruy Lopez Morphy Defense',
        side: 'w',
        weight: 4,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5'],
      },
      {
        name: 'Italian Classical',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+'],
      },
      {
        name: "Queen's Gambit Orthodox",
        side: 'w',
        weight: 4,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'Nbd7'],
      },
      {
        name: 'Open Sicilian Classical',
        side: 'w',
        weight: 3,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'Nc6', 'Be2'],
      },
      {
        name: 'French Classical White',
        side: 'w',
        weight: 2,
        moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e5', 'Nfd7'],
      },
      {
        name: 'Caro-Kann Classical White',
        side: 'w',
        weight: 2,
        moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6'],
      },
      {
        name: 'Classical e5 Defense',
        side: 'b',
        weight: 4,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5'],
      },
      {
        name: 'French Defense Classical',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'f4', 'c5', 'Nf3', 'Nc6'],
      },
      {
        name: "Queen's Gambit Declined",
        side: 'b',
        weight: 4,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3', 'Be7', 'Bf4', 'O-O', 'e3', 'c5'],
      },
      {
        name: 'Slav Defense Mainline',
        side: 'b',
        weight: 3,
        moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5', 'e3', 'e6'],
      },
      {
        name: 'Classical vs Reti',
        side: 'b',
        weight: 2,
        moves: ['Nf3', 'd5', 'g3', 'Nf6', 'Bg2', 'e6', 'O-O', 'Be7', 'd3', 'O-O'],
      },
      {
        name: 'Classical vs English',
        side: 'b',
        weight: 2,
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2', 'Nb6'],
      },
    ],
  },

  'counterattack-sicilian': {
    id: 'counterattack-sicilian',
    label: 'Sicilian & Dynamic Counterattacks',
    lines: [
      {
        name: 'Open Sicilian Yugoslav Attack',
        side: 'w',
        weight: 4,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7'],
      },
      {
        name: 'Ruy Lopez Sharp Center',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'd4', 'exd4'],
      },
      {
        name: 'Scotch Mainline',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nxc6', 'bxc6', 'e5', 'Qe7'],
      },
      {
        name: 'Queen Gambit Tarrasch Clash',
        side: 'w',
        weight: 3,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'c5', 'cxd5', 'exd5', 'Nf3', 'Nc6', 'g3', 'Nf6'],
      },
      {
        name: 'Sicilian Najdorf',
        side: 'b',
        weight: 5,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5'],
      },
      {
        name: 'Sicilian Sveshnikov',
        side: 'b',
        weight: 4,
        moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5', 'Ndb5', 'd6'],
      },
      {
        name: 'Sicilian Scheveningen',
        side: 'b',
        weight: 3,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e6', 'Be2', 'a6'],
      },
      {
        name: 'Grunfeld Defense',
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'],
      },
      {
        name: "King's Indian Classical",
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'],
      },
      {
        name: 'Dutch Leningrad',
        side: 'b',
        weight: 2,
        moves: ['d4', 'f5', 'g3', 'Nf6', 'Bg2', 'g6', 'Nf3', 'Bg7', 'O-O', 'O-O', 'c4', 'd6'],
      },
      {
        name: 'English Reversed Dragon',
        side: 'b',
        weight: 2,
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2', 'Nb6'],
      },
    ],
  },

  'hypermodern-creative': {
    id: 'hypermodern-creative',
    label: 'Hypermodern & Creative Geometry',
    lines: [
      {
        name: 'Reti Opening',
        side: 'w',
        weight: 4,
        moves: ['Nf3', 'd5', 'c4', 'd4', 'g3', 'Nc6', 'Bg2', 'e5', 'd3', 'Nf6', 'O-O', 'Be7'],
      },
      {
        name: "King's Indian Attack",
        side: 'w',
        weight: 4,
        moves: ['Nf3', 'd5', 'g3', 'Nf6', 'Bg2', 'e6', 'O-O', 'Be7', 'd3', 'O-O', 'Nbd2', 'c5'],
      },
      {
        name: 'English Fianchetto',
        side: 'w',
        weight: 3,
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2', 'Nb6', 'Nf3', 'Nc6'],
      },
      {
        name: 'Catalan Opening',
        side: 'w',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'g3', 'd5', 'Bg2', 'Be7', 'Nf3', 'O-O', 'O-O'],
      },
      {
        name: 'Rossolimo vs Sicilian',
        side: 'w',
        weight: 3,
        moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5', 'g6', 'O-O', 'Bg7', 'Re1', 'Nf6', 'c3'],
      },
      {
        name: "Alekhine's Defense",
        side: 'b',
        weight: 4,
        moves: ['e4', 'Nf6', 'e5', 'Nd5', 'd4', 'd6', 'Nf3', 'Bg4', 'Be2', 'e6', 'O-O', 'Be7'],
      },
      {
        name: 'Pirc Defense',
        side: 'b',
        weight: 3,
        moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7', 'Be2', 'O-O', 'O-O', 'c6'],
      },
      {
        name: 'Nimzo-Indian Defense',
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5', 'Nf3', 'c5'],
      },
      {
        name: "Queen's Indian Defense",
        side: 'b',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3', 'Bb7', 'Bg2', 'Be7', 'O-O', 'O-O'],
      },
      {
        name: 'Symmetrical Reti Reply',
        side: 'b',
        weight: 2,
        moves: ['Nf3', 'Nf6', 'g3', 'g6', 'Bg2', 'Bg7', 'O-O', 'O-O', 'd4', 'd6'],
      },
      {
        name: 'Hedgehog vs English',
        side: 'b',
        weight: 2,
        moves: ['c4', 'c5', 'Nf3', 'Nf6', 'g3', 'b6', 'Bg2', 'Bb7', 'O-O', 'e6', 'Nc3', 'Be7'],
      },
    ],
  },

  'positional-endgame': {
    id: 'positional-endgame',
    label: 'Positional Control & Endgame Technique',
    lines: [
      {
        name: 'Catalan Closed',
        side: 'w',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'g3', 'd5', 'Bg2', 'Be7', 'Nf3', 'O-O', 'O-O', 'dxc4'],
      },
      {
        name: "Queen's Gambit Exchange",
        side: 'w',
        weight: 4,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'cxd5', 'exd5', 'Bg5', 'Be7', 'e3', 'c6'],
      },
      {
        name: 'London System Solid',
        side: 'w',
        weight: 3,
        moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'Bd6', 'Bg3', 'O-O', 'Bd3'],
      },
      {
        name: 'English Botvinnik Structure',
        side: 'w',
        weight: 3,
        moves: ['c4', 'e5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'e4', 'd6', 'Nge2'],
      },
      {
        name: 'Ruy Lopez Closed Positional',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'd3', 'b5'],
      },
      {
        name: 'Caro-Kann Classical',
        side: 'b',
        weight: 4,
        moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6', 'h4', 'h6'],
      },
      {
        name: 'Petroff Defense',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5', 'Bd3', 'Be7'],
      },
      {
        name: 'Berlin Defense Solid',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4', 'd4', 'Nd6', 'Bxc6', 'dxc6'],
      },
      {
        name: 'Nimzo-Indian Rubinstein',
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5', 'Nf3', 'b6'],
      },
      {
        name: 'QGD Tartakower',
        side: 'b',
        weight: 4,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6'],
      },
      {
        name: 'Symmetrical English Solid',
        side: 'b',
        weight: 2,
        moves: ['c4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'Nf3', 'Nf6', 'O-O', 'O-O'],
      },
    ],
  },

  'experimental-tactical': {
    id: 'experimental-tactical',
    label: 'Unorthodox & Sharp Tactical Experiments',
    lines: [
      {
        name: 'Trompowsky Attack',
        side: 'w',
        weight: 4,
        moves: ['d4', 'Nf6', 'Bg5', 'Ne4', 'Bf4', 'd5', 'e3', 'c5', 'Bd3', 'Nf6', 'c3'],
      },
      {
        name: 'English Four Knights Sharp',
        side: 'w',
        weight: 3,
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'e4', 'Bb4', 'd3', 'd6', 'a3'],
      },
      {
        name: "Bird's Opening",
        side: 'w',
        weight: 3,
        moves: ['f4', 'd5', 'Nf3', 'Nf6', 'e3', 'g6', 'Be2', 'Bg7', 'O-O', 'O-O', 'd3'],
      },
      {
        name: 'Vienna Frank-Dracula Style',
        side: 'w',
        weight: 3,
        moves: ['e4', 'e5', 'Nc3', 'Nf6', 'Bc4', 'Nc6', 'd3', 'Bb4', 'Nf3', 'd6', 'O-O'],
      },
      {
        name: 'Sicilian Alapin Tactical',
        side: 'w',
        weight: 3,
        moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4', 'Nf3', 'Nc6', 'cxd4'],
      },
      {
        name: 'Benko Gambit',
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5', 'cxb5', 'a6', 'bxa6', 'Bxa6', 'Nc3', 'd6'],
      },
      {
        name: 'Budapest Gambit',
        side: 'b',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'e5', 'dxe5', 'Ng4', 'Nf3', 'Bc5', 'e3', 'Nc6', 'Be2', 'Ngxe5'],
      },
      {
        name: 'Sicilian Kalashnikov',
        side: 'b',
        weight: 4,
        moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'e5', 'Nb5', 'd6', 'N1c3', 'a6'],
      },
      {
        name: 'Scandinavian Portuguese Style',
        side: 'b',
        weight: 3,
        moves: ['e4', 'd5', 'exd5', 'Nf6', 'd4', 'Bg4', 'Nf3', 'Qxd5', 'Be2', 'Nc6', 'c4', 'Qf5'],
      },
      {
        name: 'Modern Defense Counterplay',
        side: 'b',
        weight: 3,
        moves: ['e4', 'g6', 'd4', 'Bg7', 'Nc3', 'd6', 'f4', 'c6', 'Nf3', 'Bg4', 'Be3', 'Qb6'],
      },
    ],
  },

  'avant-garde-master': {
    id: 'avant-garde-master',
    label: 'Avant-Garde Olympiad Master Repertoire',
    lines: [
      {
        name: 'Queen Gambit Semi-Tarrasch',
        side: 'w',
        weight: 4,
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3', 'c5', 'cxd5', 'Nxd5', 'e3', 'Nc6'],
      },
      {
        name: 'Reti Catalan Hybrid',
        side: 'w',
        weight: 4,
        moves: ['Nf3', 'd5', 'c4', 'e6', 'g3', 'Nf6', 'Bg2', 'Be7', 'O-O', 'O-O', 'd4', 'dxc4'],
      },
      {
        name: 'English Classical Master',
        side: 'w',
        weight: 3,
        moves: ['c4', 'Nf6', 'Nc3', 'e6', 'e4', 'd5', 'e5', 'd4', 'exf6', 'dxc3', 'bxc3', 'Qxf6'],
      },
      {
        name: 'Queen Gambit Anti-Nimzo',
        side: 'w',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'Bb4+', 'Bd2', 'Qe7', 'g3', 'Nc6', 'Bg2'],
      },
      {
        name: 'Nimzo-Indian Classical Master',
        side: 'b',
        weight: 5,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'Qc2', 'O-O', 'a3', 'Bxc3+', 'Qxc3', 'b6'],
      },
      {
        name: "Queen's Indian Classical Master",
        side: 'b',
        weight: 4,
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3', 'Ba6', 'b3', 'Bb4+', 'Bd2', 'Be7'],
      },
      {
        name: 'Sicilian Classical Rauzer',
        side: 'b',
        weight: 4,
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'Nc6', 'Bg5', 'e6'],
      },
      {
        name: 'French Winawer Counterplay',
        side: 'b',
        weight: 3,
        moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5', 'a3', 'Bxc3+', 'bxc3', 'Ne7'],
      },
      {
        name: 'Caro-Kann Karpov',
        side: 'b',
        weight: 3,
        moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7', 'Nf3', 'Ngf6', 'Nxf6+', 'Nxf6'],
      },
      {
        name: 'Grunfeld Exchange Master',
        side: 'b',
        weight: 3,
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'],
      },
      {
        name: 'English Hedgehog Master',
        side: 'b',
        weight: 2,
        moves: ['c4', 'c5', 'Nf3', 'Nf6', 'g3', 'b6', 'Bg2', 'Bb7', 'O-O', 'e6', 'Nc3', 'Be7'],
      },
    ],
  },
};

export const BOT_OPENING_BOOK_IDS = Object.keys(BOT_OPENING_BOOKS);

interface CompiledOpeningBook {
  byFenKey: Map<string, Map<string, number>>;
  byUciPrefix: Map<string, Map<string, number>>;
}

const compiledCache = new Map<string, CompiledOpeningBook>();

function addWeightedMove(
  table: Map<string, Map<string, number>>,
  key: string,
  uci: string,
  weight: number,
): void {
  let candidates = table.get(key);
  if (!candidates) {
    candidates = new Map<string, number>();
    table.set(key, candidates);
  }
  candidates.set(uci, (candidates.get(uci) ?? 0) + weight);
}

function compileOpeningBook(bookId: string): CompiledOpeningBook | null {
  const existing = compiledCache.get(bookId);
  if (existing) return existing;

  const book = BOT_OPENING_BOOKS[bookId];
  if (!book) return null;

  const byFenKey = new Map<string, Map<string, number>>();
  const byUciPrefix = new Map<string, Map<string, number>>();

  for (const line of book.lines) {
    const chess = new Chess();
    const uciPrefix: string[] = [];

    for (let ply = 0; ply < line.moves.length; ply++) {
      const san = line.moves[ply];
      const fenKeyBefore = normalizeFenKey(chess.fen());
      const prefixKeyBefore = uciPrefix.join(' ');
      const sideToMove: PieceColor = ply % 2 === 0 ? 'w' : 'b';

      let moveResult = null;
      try {
        moveResult = chess.move(san);
      } catch {
        moveResult = null;
      }
      if (!moveResult) break;

      const uci = `${moveResult.from}${moveResult.to}${moveResult.promotion ?? ''}`;
      if (line.side === 'both' || line.side === sideToMove) {
        addWeightedMove(byFenKey, fenKeyBefore, uci, line.weight);
        addWeightedMove(byUciPrefix, prefixKeyBefore, uci, line.weight);
      }
      uciPrefix.push(uci);
    }
  }

  const compiled: CompiledOpeningBook = { byFenKey, byUciPrefix };
  compiledCache.set(bookId, compiled);
  return compiled;
}

function inferPlyCount(fen: string, uciHistory: string[]): number {
  if (uciHistory.length > 0) return uciHistory.length;
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === 'b' ? 1 : 0;
  const fullmove = Math.max(1, parseInt(parts[5] ?? '1', 10) || 1);
  return (fullmove - 1) * 2 + turn;
}

/**
 * Looks up a weighted, FIDE-legal opening book move for a bot's repertoire.
 * Matches transposition-aware FEN keys first and falls back to exact UCI prefix.
 * Returns a lowercase UCI move (e.g. "e2e4") or null when out of book.
 */
export function lookupBotBookMove(
  openingBookId: string,
  fen: string,
  uciHistory: string[],
  rng: () => number = Math.random,
): string | null {
  const plyCount = inferPlyCount(fen, uciHistory);
  if (plyCount > MAX_BOT_BOOK_PLIES) return null;

  const compiled = compileOpeningBook(openingBookId);
  if (!compiled) return null;

  const fenKey = normalizeFenKey(fen);
  let rawCandidates = compiled.byFenKey.get(fenKey);

  if (!rawCandidates || rawCandidates.size === 0) {
    const prefixKey = uciHistory.map((m) => m.trim().toLowerCase()).join(' ');
    rawCandidates = compiled.byUciPrefix.get(prefixKey);
  }

  if (!rawCandidates || rawCandidates.size === 0) return null;

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const legalUcis = new Set<string>();
  for (const move of chess.moves({ verbose: true })) {
    legalUcis.add(`${move.from}${move.to}${move.promotion ?? ''}`);
  }

  const weighted: Array<{ uci: string; weight: number }> = [];
  let totalWeight = 0;
  for (const [uci, weight] of rawCandidates.entries()) {
    if (weight > 0 && legalUcis.has(uci)) {
      weighted.push({ uci, weight });
      totalWeight += weight;
    }
  }

  if (weighted.length === 0 || totalWeight <= 0) return null;

  const roll = Math.min(0.999999, Math.max(0, rng())) * totalWeight;
  let cumulative = 0;
  for (const entry of weighted) {
    cumulative += entry.weight;
    if (roll < cumulative) {
      return entry.uci;
    }
  }

  return weighted[weighted.length - 1].uci;
}
