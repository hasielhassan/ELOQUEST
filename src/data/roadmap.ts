import type { RoadmapNode } from '../core/storage/types';

export const ROADMAP_NODES: RoadmapNode[] = [
  {
    id: 'n1',
    title: { en: 'Instant Mate Vision', es: 'Visión de Mate Instantánea' },
    subtitle: {
      en: 'Back-rank mates, batteries & Black perspective',
      es: 'Mate del Pasillo, baterías y visión con Negras',
    },
    xp: 70,
    puzzleIds: ['p1', 'p2', 'p14'],
    methodology: 'woodpecker',
    estimatedMinutes: 4,
  },
  {
    id: 'n2',
    title: { en: 'Tactical Weapons: Forks', es: 'Armas Tácticas: Tenedores' },
    subtitle: {
      en: 'Double attacks with Queen & Royal Knight leaps',
      es: 'Ataques dobles con Dama y saltos de Caballo',
    },
    xp: 85,
    puzzleIds: ['p3', 'p4'],
    methodology: 'tactical',
    estimatedMinutes: 4,
  },
  {
    id: 'n3',
    title: { en: 'Sharp Opening Traps', es: 'Trampas de Apertura Agresivas' },
    subtitle: {
      en: 'Fried Liver Attack, Legal’s Mate & Diagonal Pins',
      es: 'Ataque Fried Liver, Mate de Légal y Clavadas',
    },
    xp: 110,
    puzzleIds: ['p6', 'p13', 'p5'],
    methodology: 'traps',
    estimatedMinutes: 6,
  },
  {
    id: 'n4',
    title: { en: 'X-Rays & Discovered Strikes', es: 'Rayos X y Descubiertas' },
    subtitle: {
      en: 'Win decisive material with tempo',
      es: 'Gana material decisivo con ganancia de tiempo',
    },
    xp: 115,
    puzzleIds: ['p7', 'p8'],
    methodology: 'positional',
    estimatedMinutes: 5,
  },
  {
    id: 'n5',
    title: { en: 'Grandmaster Sacrifices', es: 'Sacrificios de Gran Maestro' },
    subtitle: {
      en: 'Arabian Mate, Morphy’s Opera & Smothered Mate',
      es: 'Mate Árabe, Ópera de Morphy y Mate de la Coz',
    },
    xp: 160,
    puzzleIds: ['p9', 'p10', 'p15', 'p12'],
    methodology: 'tactical',
    estimatedMinutes: 7,
  },
  {
    id: 'n6',
    title: { en: 'Winning Endgame Technique', es: 'Técnica de Finales Ganadores' },
    subtitle: {
      en: 'Pawn breakthroughs & King opposition mastery',
      es: 'Ruptura de peones y oposición de Reyes',
    },
    xp: 135,
    puzzleIds: ['p11', 'p16'],
    methodology: 'positional',
    estimatedMinutes: 5,
  },
];
