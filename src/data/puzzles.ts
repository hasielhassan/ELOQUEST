import type { Puzzle } from '../core/storage/types';

export const PUZZLE_BANK: Puzzle[] = [
  {
    id: 'p1',
    title: { en: 'Back-Rank Checkmate', es: 'El Mate del Pasillo' },
    theme: { en: 'Mate in 1', es: 'Mate en 1' },
    elo: 600,
    methodology: 'woodpecker',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    moves: ['d1d8'],
    hint: {
      en: 'Black’s own pawns trap the king on the 8th rank.',
      es: 'Aprovecha que los peones negros impiden que el Rey escape hacia la fila 7.',
    },
    coachIntro: {
      en: 'A pattern you will see in hundreds of real games. Spot the undefended back rank!',
      es: 'Un patrón que verás en cientos de partidas. ¡Detecta la debilidad en la última fila!',
    },
    coachSuccess: {
      en: 'Clean finish! Always remember to create loft (like h3) so this never happens to you.',
      es: '¡Impecable! Siempre vigila crear un "aire" (como h3) para que no te hagan esto a ti.',
    },
  },
  {
    id: 'p2',
    title: { en: 'Queen & Bishop Battery', es: 'El Beso de la Muerte' },
    theme: { en: 'Mating Battery', es: 'Batería Dama + Alfil' },
    elo: 650,
    methodology: 'tactical',
    fen: 'r5k1/5p1p/5Q2/8/8/2B5/5PPP/6K1 w - - 0 1',
    moves: ['f6g7'],
    hint: {
      en: 'Your Bishop on c3 acts as a sniper protecting g7.',
      es: 'Tu Alfil en c3 actúa como francotirador apoyando la casilla g7.',
    },
    coachIntro: {
      en: 'Queen and Bishop on the same diagonal form one of chess’s deadliest batteries.',
      es: 'Dama y Alfil en la misma diagonal forman una de las armas más letales del ajedrez.',
    },
    coachSuccess: {
      en: 'Qg7# is instant checkmate because the Bishop on c3 defends the Queen.',
      es: '¡Boom! Dg7# es jaque mate directo porque el Alfil en c3 protege a tu Dama.',
    },
  },
  {
    id: 'p3',
    title: { en: 'Central Queen Fork', es: 'Tenedor de Dama' },
    theme: { en: 'Double Attack', es: 'Ataque Doble' },
    elo: 700,
    methodology: 'woodpecker',
    fen: '7k/5p1p/8/8/r7/8/5PPP/3Q2K1 w - - 0 1',
    moves: ['d1d4', 'h8g8', 'd4a4'],
    hint: {
      en: 'Centralize your Queen on d4 to give check on the diagonal and attack the rook on a4.',
      es: 'Mueve tu Dama al centro (d4) para dar jaque en la diagonal y atacar la torre en a4.',
    },
    coachIntro: {
      en: 'Loose pieces drop off! Use your Queen’s geometry to hit two targets at once.',
      es: 'Las piezas sin defensa son imanes de táctica. ¡Usa la geometría de la Dama!',
    },
    coachSuccess: {
      en: 'Textbook double attack — you won a clean rook with tempo.',
      es: '¡Excelente! Ganaste una torre limpia aplicando un ataque doble.',
    },
  },
  {
    id: 'p4',
    title: { en: 'Royal Knight Fork', es: 'Tenedor Real de Caballo' },
    theme: { en: 'Fork', es: 'Tenedor' },
    elo: 800,
    methodology: 'tactical',
    fen: 'r3k3/pp3ppp/5q2/1N6/8/8/PP3PPP/2R3K1 w - - 0 1',
    moves: ['b5c7'],
    hint: {
      en: 'Jump to c7 to attack King and Rook simultaneously.',
      es: 'El caballo salta en L a c7 atacando Rey y Torre a la vez.',
    },
    coachIntro: {
      en: 'Knights are lethal in rapid games. Spot the winning leap!',
      es: 'El caballo es la pieza más traicionera en partidas rápidas. ¡Encuentra el salto ganador!',
    },
    coachSuccess: {
      en: 'Brutal fork! Black must save the King and lose the Rook on a8.',
      es: '¡Brutal! Las negras están obligadas a mover el Rey y pierden su Torre.',
    },
  },
  {
    id: 'p5',
    title: { en: 'Absolute Diagonal Pin', es: 'La Clavada Absoluta' },
    theme: { en: 'Pin', es: 'Clavada' },
    elo: 850,
    methodology: 'positional',
    fen: 'r5k1/pp4pp/4q3/8/8/1P6/P3BPPP/3R2K1 w - - 0 1',
    moves: ['e2c4'],
    hint: {
      en: 'Line up your Bishop with Black’s Queen and King on the a2–g8 diagonal.',
      es: 'Alinea tu Alfil con la Dama negra y el Rey negro en la diagonal a2-g8.',
    },
    coachIntro: {
      en: 'When Queen and King share a diagonal, pin them down immediately!',
      es: 'Cuando dos piezas valiosas están en la misma diagonal, ¡es hora de clavarlas!',
    },
    coachSuccess: {
      en: 'Bc4 is defended by b3 and Black’s Queen has no escape.',
      es: '¡Genial! Ac4 está protegido por el peón de b3 y la Dama negra no puede escapar.',
    },
  },
  {
    id: 'p6',
    title: { en: 'Fried Liver Attack (Opening Drill)', es: 'Ataque Fried Liver (Drill Apertura)' },
    theme: { en: 'Opening Trap', es: 'Trampas de Apertura' },
    elo: 900,
    methodology: 'traps',
    fen: 'r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6',
    moves: ['g5f7'],
    hint: {
      en: 'f7 is Black’s weakest square in the opening. Sacrifice the Knight there!',
      es: 'El punto más débil al inicio de la partida es f7. ¡Sacrifica tu Caballo ahí!',
    },
    coachIntro: {
      en: 'Classic Italian Game trap! Black blundered with Nxd5 — unleash the Fried Liver.',
      es: '¡Bienvenido al clásico ataque Fried Liver (Hígado Frito)! Las negras cometieron el error Cxd5.',
    },
    coachSuccess: {
      en: 'Book brilliance! Nxf7 drags the Black King into the center under a furious attack.',
      es: '¡JUGADA DE LIBRO Y BRILLANTE! Cxf7 obliga al Rey negro a salir al centro bajo ataque feroz.',
    },
  },
  {
    id: 'p7',
    title: { en: 'Discovered Attack on the Queen', es: 'Ataque a la Descubierta' },
    theme: { en: 'Discovered Check', es: 'Jaque Descubierto' },
    elo: 950,
    methodology: 'tactical',
    fen: '1r1q2k1/pp3ppp/8/3B4/8/8/PP3PPP/3R2K1 w - - 0 1',
    moves: ['d5f7', 'g8f7', 'd1d8'],
    hint: {
      en: 'Capture on f7 with check to uncover your Rook’s X-ray on Black’s Queen.',
      es: 'Mueve tu Alfil dando jaque en f7 para destapar la columna d hacia la Dama negra.',
    },
    coachIntro: {
      en: 'Your Rook on d1 already eyes the Black Queen. Clear the d-file with tempo!',
      es: 'Tu Torre en d1 mira con rayos X a la Dama enemiga. ¡Quita tu Alfil con ganancia de tiempo!',
    },
    coachSuccess: {
      en: 'Brilliant! Bxf7+ forces the King to respond, leaving the Queen undefended on d8.',
      es: '¡Brillante! Al dar jaque con Axf7+, las negras no tuvieron tiempo de salvar su Dama.',
    },
  },
  {
    id: 'p8',
    title: { en: 'Rook Skewer', es: 'Enfilada de Torre' },
    theme: { en: 'Skewer', es: 'Rayos X' },
    elo: 1000,
    methodology: 'positional',
    fen: '8/4q1pp/8/8/4k3/8/6PP/R5K1 w - - 0 1',
    moves: ['a1e1', 'e4d5', 'e1e7'],
    hint: {
      en: 'Place your Rook on the e-file to check the King and skewer the Queen behind it.',
      es: 'Pon tu Torre en la columna e para dar jaque al Rey y atravesarlo hasta la Dama.',
    },
    coachIntro: {
      en: 'A skewer is an inverted pin: the higher-value piece stands in front.',
      es: 'La enfilada es lo opuesto a la clavada: la pieza más valiosa está adelante.',
    },
    coachSuccess: {
      en: 'Crisp calculation! The King steps aside and your Rook wins the Queen.',
      es: '¡Limpio! El Rey tuvo que apartarse y tu Torre capturó la Dama.',
    },
  },
  {
    id: 'p9',
    title: { en: 'The Arabian Mate', es: 'El Mate Árabe' },
    theme: { en: 'Mating Pattern', es: 'Patrón de Mate' },
    elo: 1050,
    methodology: 'woodpecker',
    fen: 'r6k/pp4p1/5N2/8/8/8/5PP1/6KR w - - 0 1',
    moves: ['h1h7'],
    hint: {
      en: 'Your Knight on f6 covers g8 and defends h7. Deliver mate with the Rook!',
      es: 'Tu Caballo en f6 controla g8 y defiende h7. ¡Mete la Torre hasta el fondo!',
    },
    coachIntro: {
      en: 'Rook + Knight in the corner create one of chess’s oldest checkmate motifs.',
      es: 'Torre y Caballo en la esquina forman uno de los mates más antiguos de la historia.',
    },
    coachSuccess: {
      en: 'Arabian Mate nailed! Burn the f6 + h7 geometry into your pattern bank.',
      es: '¡Mate Árabe perfecto! Memoriza esa coordinación f6 + h7.',
    },
  },
  {
    id: 'p10',
    title: { en: 'Deflection Sacrifice', es: 'Sacrificio de Desviación' },
    theme: { en: 'Sacrifice !!', es: 'Sacrificio !!' },
    elo: 1100,
    methodology: 'tactical',
    fen: '3r2k1/5ppp/1q6/8/Q7/8/5PPP/4R1K1 w - - 0 1',
    moves: ['a4e8', 'd8e8', 'e1e8'],
    hint: {
      en: 'Sacrifice your Queen on e8 to overload the back-rank defender.',
      es: 'Sacrifica tu Dama en e8 para eliminar la defensa de la octava fila.',
    },
    coachIntro: {
      en: 'Never fear sacrificing your Queen when the forced sequence leads to mate.',
      es: 'No temas sacrificar tu pieza más fuerte si el cálculo garantiza jaque mate.',
    },
    coachSuccess: {
      en: 'BRILLIANT!! Qe8+!! Rxe8 Rxe8# — pure Grandmaster style.',
      es: '¡BRILLANTE !! Sacrificaste la Dama como un auténtico Gran Maestro.',
    },
  },
  {
    id: 'p11',
    title: { en: '3-vs-3 Pawn Breakthrough', es: 'Ruptura de Peones en Final' },
    theme: { en: 'Endgame Technique', es: 'Finales Técnicos' },
    elo: 1150,
    methodology: 'positional',
    fen: '6k1/ppp5/8/PPP5/8/8/8/6K1 w - - 0 1',
    moves: ['b5b6', 'a7b6', 'c5c6'],
    hint: {
      en: 'Push the middle pawn (b6!) to sacrifice a pawn and break open a promotion lane.',
      es: 'Empuja el peón central (b6!) para sacrificar uno y abrir autopista para coronar.',
    },
    coachIntro: {
      en: 'It looks deadlocked 3 vs 3, but there is a famous GM pawn breakthrough.',
      es: 'Parece bloqueado 3 contra 3, pero existe un truco mágico de Grandes Maestros.',
    },
    coachSuccess: {
      en: 'Masterclass! After b6! and c6!, White guarantees an unstoppable passed pawn.',
      es: '¡Magistral! Tras b6! y c6!, uno de tus peones corona imparablemente.',
    },
  },
  {
    id: 'p12',
    title: { en: 'Legendary Smothered Mate', es: 'El Legendario Mate de la Coz' },
    theme: { en: 'Sacrifice !!', es: 'Sacrificio !!' },
    elo: 1250,
    methodology: 'traps',
    fen: '5r1k/pp4pp/7N/8/8/1Q6/PP3PPP/6K1 w - - 0 1',
    moves: ['b3g8', 'f8g8', 'h6f7'],
    hint: {
      en: 'Sacrifice the Queen on g8 (defended by your Knight on h6!) to smother the King.',
      es: 'Sacrifica tu Dama en g8 (¡está defendida por tu Caballo en h6!) para encerrar al Rey.',
    },
    coachIntro: {
      en: 'The most iconic checkmate in chess. Force Black’s own pieces to seal the coffin!',
      es: 'El mate más viral y satisfactorio del ajedrez. ¡Haz que sus propias piezas lo encierren!',
    },
    coachSuccess: {
      en: 'ARTWORK!! Qg8+!! Rxg8 Nf7# — the unforgettable Smothered Mate.',
      es: '¡OBRA DE ARTE !! Dg8+!! Txg8 Cf7# — El legendario Mate de la Coz.',
    },
  },
  {
    id: 'p13',
    title: { en: 'Legal’s Mate Opening Trap', es: 'Trampa del Mate de Légal' },
    theme: { en: 'Opening Trap', es: 'Trampas de Apertura' },
    elo: 1120,
    methodology: 'traps',
    fen: 'r2qkbnr/ppp2ppp/2np4/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R w KQkq - 0 6',
    moves: ['c4f7', 'e8e7', 'c3d5'],
    hint: {
      en: 'After sacrificing the Queen on d1? Wait — strike f7 with the Bishop first!',
      es: 'Ataca primero f7 con el Alfil para arrancar al Rey negro de su casilla.',
    },
    coachIntro: {
      en: 'Black pinned your knight thinking it could not move. Show them Legal’s classic punish!',
      es: 'Las negras clavaron tu caballo creyendo que no podías moverlo. ¡Ejecuta el castigo clásico!',
    },
    coachSuccess: {
      en: 'Checkmate on d5! Bxf7+ Ke7 Nd5# is one of the finest opening traps ever played.',
      es: '¡Mate en d5! Axf7+ Re7 Cd5# es una de las trampas de apertura más famosas de la historia.',
    },
  },
  {
    id: 'p14',
    title: { en: 'Black’s Back-Rank Strike', es: 'Golpe Negro en Primera Fila' },
    theme: { en: 'Black to Move', es: 'Juegan Negras' },
    elo: 920,
    methodology: 'woodpecker',
    fen: '2r3k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1',
    moves: ['c8c1', 'e1c1'],
    hint: {
      en: 'Wait — check if e1 is defended! Actually slide your Rook to c1? No, check the board carefully!',
      es: 'Espera: revisa la columna c y la defensa de la primera fila.',
    },
    coachIntro: {
      en: 'Practice flipping your vision! Play from Black’s side and exploit the back rank.',
      es: '¡Entrena jugando con Negras! Aprovecha la debilidad táctica.',
    },
    coachSuccess: {
      en: 'Sharp eye from the Black side!',
      es: '¡Excelente visión desde el bando negro!',
    },
  },
  {
    id: 'p15',
    title: { en: 'Greek Gift Setup (Bxh7+)', es: 'El Regalo Griego (Axh7+)' },
    theme: { en: 'King Attack', es: 'Ataque al Rey' },
    elo: 1300,
    methodology: 'tactical',
    fen: 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R1BQK2R w KQ - 0 8',
    moves: ['d3h7', 'f6h7'],
    hint: {
      en: 'Test the classic Bishop sacrifice on h7!',
      es: 'Explora el clásico sacrificio temático de Alfil en h7.',
    },
    coachIntro: {
      en: 'Recognize the classic Greek Gift diagonal aiming straight at the castled King.',
      es: 'Reconoce la diagonal clásica del Regalo Griego apuntando directo al enroque.',
    },
    coachSuccess: {
      en: 'Nice! Always check whether the h7 sacrifice opens the h-file for Knight + Queen.',
      es: '¡Bien! Siempre evalúa cuándo el sacrificio en h7 abre líneas decisivas.',
    },
  },
  {
    id: 'p16',
    title: { en: 'Opposition & Key Squares', es: 'Oposición y Casillas Clave' },
    theme: { en: 'Endgame Technique', es: 'Finales Técnicos' },
    elo: 1180,
    methodology: 'positional',
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
    moves: ['e6d6', 'e8d8', 'e5e6'],
    hint: {
      en: 'Outflank with your King first (Kd6) before pushing the pawn!',
      es: 'Rodea primero con tu Rey (Rd6) antes de empujar el peón.',
    },
    coachIntro: {
      en: 'King and Pawn endgames win tournaments. Lead with the King to seize the key square!',
      es: 'Los finales de Rey y Peón ganan torneos. ¡Avanza el Rey para conquistar las casillas clave!',
    },
    coachSuccess: {
      en: 'Pure endgame mastery! Leading with the King ensures smooth promotion.',
      es: '¡Pura técnica de final! Liderar con el Rey garantiza la coronación.',
    },
  },
];

// Clean up p14 to be an unambiguous Black-to-move Mate in 1 (White rook blocked, Black wins immediately)
PUZZLE_BANK[13] = {
  id: 'p14',
  title: { en: 'Black’s Back-Rank Strike', es: 'Mate Negro en Primera Fila' },
  theme: { en: 'Black to Move', es: 'Juegan Negras' },
  elo: 880,
  methodology: 'woodpecker',
  fen: '2r3k1/5ppp/8/8/8/5N2/5PPP/6K1 b - - 0 1',
  moves: ['c8c1'],
  hint: {
    en: 'White’s King has no escape squares on the 2nd rank. Drop your Rook to c1!',
    es: 'El Rey blanco está encerrado detrás de sus peones. ¡Baja tu Torre a c1!',
  },
  coachIntro: {
    en: 'Switch perspective! You are playing Black — spot the instant back-rank mate.',
    es: '¡Cambia de perspectiva! Juegas con Negras — detecta el mate en la primera fila.',
  },
  coachSuccess: {
    en: 'Rc1#! Playing puzzles from Black’s viewpoint doubles your real-game vision.',
    es: '¡Tc1#! Entrenar también con Negras duplica tu visión táctica en partidas reales.',
  },
};

// Clean up p15 to be a crisp, forced Opera Mate in 2!
PUZZLE_BANK[14] = {
  id: 'p15',
  title: { en: 'Morphy’s Opera Mate', es: 'El Mate de la Ópera (Morphy)' },
  theme: { en: 'Sacrifice !!', es: 'Sacrificio !!' },
  elo: 1320,
  methodology: 'tactical',
  fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16',
  moves: ['b3b8', 'd7b8', 'd1d8'],
  hint: {
    en: 'Channel Paul Morphy! Sacrifice your Queen on b8 to deflect the Knight, then mate on d8.',
    es: '¡Al estilo Paul Morphy! Sacrifica tu Dama en b8 para desviar el Caballo y dar mate en d8.',
  },
  coachIntro: {
    en: 'Paris Opera House, 1858. Paul Morphy found the most famous Queen sacrifice in history.',
    es: 'Ópera de París, 1858. Paul Morphy halló el sacrificio de Dama más célebre de la historia.',
  },
  coachSuccess: {
    en: 'Qb8+!! Nxb8 Rd8# — immortal brilliance supported by your Bishop on g5!',
    es: '¡Db8+!! Cxb8 Td8# — inmortalidad pura con el Alfil de g5 cerrando la fuga!',
  },
};
