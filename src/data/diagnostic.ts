import type { DiagnosticTest } from '../core/storage/types';

export const DIAGNOSTIC_TESTS: DiagnosticTest[] = [
  {
    id: 'diag1',
    levelLabel: {
      en: 'Level 1 • Mate Vision',
      es: 'Nivel 1 • Visión de Mate',
    },
    title: {
      en: 'Deliver Checkmate in 1',
      es: 'Encuentra el Jaque Mate en 1',
    },
    prompt: {
      en: 'White to move. The Black king is boxed in behind its own pawns. Finish the game on the back rank!',
      es: 'Juegan las Blancas. El rey negro está atrapado detrás de sus propios peones. ¡Remata la partida!',
    },
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    solution: ['d1d8'],
    hintText: {
      en: 'The 8th rank is completely undefended. Slide your Rook all the way up.',
      es: 'La octava fila está completamente indefensa. Usa tu Torre.',
    },
    hintArrow: { from: 'd1', to: 'd8', color: '#2f855a' },
    eloPoints: 250,
    skill: 'tactics',
  },
  {
    id: 'diag2',
    levelLabel: {
      en: 'Level 2 • Tactical Strike',
      es: 'Nivel 2 • Golpe Táctico',
    },
    title: {
      en: 'Execute a Royal Knight Fork',
      es: 'Aplica un Tenedor Mortal',
    },
    prompt: {
      en: 'White to move. Find the Knight leap that attacks the Black King and Rook simultaneously.',
      es: 'Juegan las Blancas. Encuentra la jugada de Caballo que ataca al Rey y a la Torre negra al mismo tiempo.',
    },
    fen: 'r3k3/pp3ppp/5q2/1N6/8/8/PP3PPP/2R3K1 w - - 0 1',
    solution: ['b5c7'],
    hintText: {
      en: 'Look at c7: your Knight gives check and forks the rook on a8.',
      es: 'Busca la casilla c7: desde ahí tu caballo da jaque y amenaza la torre de a8.',
    },
    hintArrow: { from: 'b5', to: 'c7', color: '#0ea5a4' },
    eloPoints: 300,
    skill: 'tactics',
  },
  {
    id: 'diag3',
    levelLabel: {
      en: 'Level 3 • Brilliant Sacrifice (!!)',
      es: 'Nivel 3 • Sacrificio Brillante (!!)',
    },
    title: {
      en: 'Sacrifice the Queen for Mate in 2',
      es: 'Sacrifica la Dama para dar Mate en 2',
    },
    prompt: {
      en: 'White to move. Think like a Grandmaster — deflect the defending rook with a bold sacrifice.',
      es: 'Juegan las Blancas. ¡Piensa como un Gran Maestro! Desvía a la torre defensora con un sacrificio épico.',
    },
    fen: '3r2k1/5ppp/1q6/8/Q7/8/5PPP/4R1K1 w - - 0 1',
    solution: ['a4e8', 'd8e8', 'e1e8'],
    hintText: {
      en: 'Invade e8 with your Queen! Once Black captures with the rook, your Rook on e1 finishes it.',
      es: 'Tu Dama puede invadir e8 con jaque. Si la torre negra captura, tu Torre en e1 remata.',
    },
    hintArrow: { from: 'a4', to: 'e8', color: '#f0927d' },
    eloPoints: 350,
    skill: 'vision',
  },
];
