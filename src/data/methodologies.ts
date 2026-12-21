import type { Methodology } from '../core/storage/types';

export const METHODOLOGIES: Methodology[] = [
  {
    id: 'tactical',
    name: { en: 'Explosive Tactician', es: 'Táctico Explosivo' },
    tagline: {
      en: 'Direct king attacks, sacrifices & sharp calculation',
      es: 'Ataque directo, sacrificios y cálculo rápido',
    },
    inspiredBy: 'Mikhail Tal & GothamChess',
    description: {
      en: 'Built for players who love initiative. Train castled-king sacrifices, double attacks, deflections, and decisive checkmate patterns.',
      es: 'Ideal si te aburren las partidas lentas. Entrenarás sacrificios en el enroque, ataques dobles y patrones de mate fulminante.',
    },
    focus: {
      en: ['Deep calculation', 'Thematic sacrifices', 'King-side attack'],
      es: ['Cálculo de variantes', 'Sacrificios temáticos', 'Ataque al Rey'],
    },
    accentColor: '#e06d3b',
  },
  {
    id: 'traps',
    name: { en: 'Opening Trap Hunter', es: 'Cazador de Trampas (Drills)' },
    tagline: {
      en: 'Spaced-repetition drills for sharp gambits & lines',
      es: 'Repetición espaciada de gambitos y líneas agudas',
    },
    inspiredBy: 'Chessly & Stafford Gambit',
    description: {
      en: 'Build venomous opening muscle memory with SM-2 spaced repetition drills. Punish inaccurate moves right out of the opening.',
      es: 'Aprende repertorios venenosos con memoria muscular mediante drills interactivos. Sorprende a tus rivales desde la jugada 5.',
    },
    focus: {
      en: ['Aggressive openings', 'Spaced repetition (SM-2)', 'Punishing errors'],
      es: ['Aperturas agresivas', 'Repetición espaciada', 'Castigo de errores'],
    },
    accentColor: '#f0927d',
  },
  {
    id: 'positional',
    name: { en: 'Positional Architect', es: 'Arquitecto Posicional' },
    tagline: {
      en: 'Board domination, outposts & endgame mastery',
      es: 'Control total del tablero y asfixia estratégica',
    },
    inspiredBy: 'Magnus Carlsen & Capablanca',
    description: {
      en: 'Control key central squares, squeeze every piece to maximum activity, and convert slight edges cleanly in the endgame.',
      es: 'Domina el centro, mejora tus piezas paso a paso y convierte pequeñas ventajas en victorias limpias en el final.',
    },
    focus: {
      en: ['Pawn structure', 'Weak squares', 'Endgame technique'],
      es: ['Estructura de peones', 'Casillas débiles', 'Técnica de finales'],
    },
    accentColor: '#365949',
  },
  {
    id: 'woodpecker',
    name: { en: 'Lightning Vision', es: 'Visión Relámpago (Patrones)' },
    tagline: {
      en: 'Instant tactical pattern recognition under time pressure',
      es: 'Reconocimiento táctico instantáneo en alta velocidad',
    },
    inspiredBy: 'Woodpecker Method & Puzzle Rush',
    description: {
      en: 'Wire your intuition to spot mates, forks, and hanging pieces in under 3 seconds. Built to skyrocket Blitz & Rapid rating.',
      es: 'Entrena tu cerebro para ver mates y tenedores en menos de 3 segundos sin calcular de más. Perfecto para subir ELO en Blitz.',
    },
    focus: {
      en: ['Instant pattern recall', 'Speed tactics', 'Zero blunders'],
      es: ['Reconocimiento visual', 'Táctica bajo presión', 'Cero blunders'],
    },
    accentColor: '#0ea5a4',
  },
];
