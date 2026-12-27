/**
 * Curated multi-stage branching interactive lessons for ELOQUEST.
 *
 * Each lesson maps to a RoadmapNode (`n1`..`n6`), pairs EN and ES coaching
 * copy with constructive non-punitive 'playable' feedback, concrete 'mistake'
 * refutations, visual board arrows, and an unrated capstone battle against a
 * historical personality bot.
 */

import type { InteractiveLesson } from '../core/training/LessonEngine';

export const INTERACTIVE_LESSONS: readonly InteractiveLesson[] = [
  // =========================================================================
  // 1. Opening Principles & Italian Center Control (n3, vs Benjamin Franklin)
  // =========================================================================
  {
    id: 'lesson-italian-center',
    moduleId: 'n3',
    motif: 'opening-center',
    difficultyElo: 850,
    titleEn: 'Opening principles and Italian center control',
    titleEs: 'Principios de apertura y control central en la Italiana',
    summaryEn:
      'Prepare the classic c3 and d4 pawn break in the Italian Game to seize central space with tempo.',
    summaryEs:
      'Prepara la ruptura clásica c3 y d4 en la Apertura Italiana para conquistar el centro con ganancia de tiempo.',
    steps: [
      {
        id: 'italian-step-1',
        fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        orientation: 'w',
        promptEn:
          'Black developed smoothly with Bc5. Prepare to build a full pawn center with d4.',
        promptEs:
          'Las negras desarrollaron bien con Ac5. Prepara un centro completo de peones con d4.',
        hintEn:
          'Support the d4 square with a pawn move first so you can recapture with a pawn.',
        hintEs:
          'Apoya primero la casilla d4 con un peón para poder recapturar de peón.',
        highlightSquares: ['c2', 'c3', 'd4'],
        arrows: [
          { from: 'c2', to: 'c3', color: 'accent' },
          { from: 'c3', to: 'd4', color: 'gold' },
        ],
        branches: [
          {
            uci: 'c2c3',
            grade: 'best',
            feedbackEn:
              'Excellent! c3 prepares an immediate d4 break and opens a safe retreat square for your bishop on c2.',
            feedbackEs:
              '¡Excelente! c3 prepara la ruptura inmediata d4 y abre una casilla segura para tu alfil en c2.',
            replyUci: 'g8f6',
            nextStepId: 'italian-step-2',
            arrows: [{ from: 'd2', to: 'd4', color: 'accent' }],
          },
          {
            uci: 'd2d3',
            grade: 'playable',
            feedbackEn:
              'Playable and solid, but c3 is more ambitious and prepares d4 to claim the full center.',
            feedbackEs:
              'Jugable y sólida, pero c3 es más ambiciosa y prepara d4 para dominar todo el centro.',
            arrows: [
              { from: 'c2', to: 'c3', color: 'gold' },
              { from: 'd2', to: 'd4', color: 'accent' },
            ],
          },
          {
            uci: 'e1g1',
            grade: 'playable',
            feedbackEn:
              'Playable! Castling is always healthy, though c3 puts faster central pressure on Black.',
            feedbackEs:
              '¡Jugable! Enrocar siempre es sano, pero c3 ejerce presión central más rápido sobre las negras.',
            arrows: [{ from: 'c2', to: 'c3', color: 'gold' }],
          },
          {
            uci: 'c4f7',
            grade: 'mistake',
            feedbackEn:
              'Sacrificing on f7 right now gives up your active bishop for a single pawn after Kxf7.',
            feedbackEs:
              'Sacrificar en f7 ahora entrega tu alfil activo por un solo peón tras Rxf7.',
            refutationSan: 'Kxf7',
            arrows: [{ from: 'e8', to: 'f7', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Stay focused on central control. Look for a pawn move that prepares d4 with support.',
        defaultMistakeEs:
          'Concéntrate en el control central. Busca una jugada de peón que prepare d4 con apoyo.',
      },
      {
        id: 'italian-step-2',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R w KQkq - 1 5',
        orientation: 'w',
        promptEn:
          'Black answered with Nf6, attacking e4. Strike the center now with tempo.',
        promptEs:
          'Las negras respondieron con Cf6 atacando e4. Golpea el centro ahora con ganancia de tiempo.',
        hintEn:
          'Push your central d-pawn two squares to challenge e5 and attack the bishop on c5.',
        hintEs:
          'Avanza tu peón central d dos casillas para desafiar e5 y atacar al alfil en c5.',
        highlightSquares: ['d2', 'd4', 'c5'],
        arrows: [{ from: 'd2', to: 'd4', color: 'accent' }],
        branches: [
          {
            uci: 'd2d4',
            grade: 'best',
            feedbackEn:
              'Great central strike! d4 challenges e5 and forces Black to give up their central foothold.',
            feedbackEs:
              '¡Gran golpe central! d4 desafía e5 y obliga a las negras a ceder su punto de apoyo en el centro.',
            replyUci: 'e5d4',
            nextStepId: 'italian-step-3',
            arrows: [{ from: 'c3', to: 'd4', color: 'gold' }],
          },
          {
            uci: 'd2d3',
            grade: 'playable',
            feedbackEn:
              'Playable, defending e4 quietly, but after playing c3 you can seize the center immediately with d4.',
            feedbackEs:
              'Jugable, defendiendo e4 con calma, pero tras jugar c3 puedes tomar el centro de inmediato con d4.',
            arrows: [{ from: 'd2', to: 'd4', color: 'gold' }],
          },
          {
            uci: 'e1g1',
            grade: 'playable',
            feedbackEn:
              'Playable, though d4 immediately fights for central space while attacking the c5 bishop.',
            feedbackEs:
              'Jugable, aunque d4 lucha de inmediato por el espacio central mientras ataca al alfil de c5.',
            arrows: [{ from: 'd2', to: 'd4', color: 'gold' }],
          },
          {
            uci: 'f3g5',
            grade: 'mistake',
            feedbackEn:
              'Attacking f7 prematurely lets Black castle safely with O-O while your knight stands offside.',
            feedbackEs:
              'Atacar f7 antes de tiempo permite que las negras enroquen tranquilamente con O-O dejando tu caballo mal ubicado.',
            refutationSan: 'O-O',
            arrows: [{ from: 'e8', to: 'g8', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Use the c3 preparation you just built. Strike the center directly on d4.',
        defaultMistakeEs:
          'Aprovecha la preparación de c3 que acabas de hacer. Golpea el centro directamente en d4.',
      },
      {
        id: 'italian-step-3',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b5/2BpP3/2P2N2/PP3PPP/RNBQK2R w KQkq - 0 6',
        orientation: 'w',
        promptEn:
          'Black captured exd4. Recapture to form a classic two-pawn center with tempo on the c5 bishop.',
        promptEs:
          'Las negras capturaron exd4. Recaptura para formar un centro clásico de dos peones ganando tiempo sobre el alfil de c5.',
        hintEn:
          'Recapture with the c3 pawn so d4 and e4 control the heart of the board.',
        hintEs:
          'Recaptura con el peón de c3 para que d4 y e4 dominen el corazón del tablero.',
        highlightSquares: ['c3', 'd4', 'e4'],
        arrows: [{ from: 'c3', to: 'd4', color: 'accent' }],
        branches: [
          {
            uci: 'c3d4',
            grade: 'best',
            feedbackEn:
              'Textbook Italian center! cxd4 creates a powerful e4 and d4 duo while forcing the c5 bishop to move.',
            feedbackEs:
              '¡Centro italiano de manual! cxd4 crea una poderosa dupla en e4 y d4 mientras obliga a retirarse al alfil de c5.',
            replyUci: 'c5b4',
            arrows: [
              { from: 'd4', to: 'c5', color: 'accent' },
              { from: 'e4', to: 'e5', color: 'gold' },
            ],
          },
          {
            uci: 'e4e5',
            grade: 'playable',
            feedbackEn:
              'Playable and sharp, but cxd4 first secures a rock-solid two-pawn center and hits the c5 bishop.',
            feedbackEs:
              'Jugable y aguda, pero cxd4 asegura primero un centro sólido de dos peones y ataca al alfil de c5.',
            arrows: [{ from: 'c3', to: 'd4', color: 'gold' }],
          },
          {
            uci: 'f3d4',
            grade: 'mistake',
            feedbackEn:
              'Recapturing with the knight wastes your c3 preparation and lets Black liquidate with Nxd4.',
            feedbackEs:
              'Recapturar con el caballo desperdicia tu preparación de c3 y permite que las negras simplifiquen con Cxd4.',
            refutationSan: 'Nxd4',
            arrows: [{ from: 'c6', to: 'd4', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Keep your two central pawns side by side. Recapture on d4 with your c-pawn.',
        defaultMistakeEs:
          'Mantén tus dos peones centrales juntos. Recaptura en d4 con tu peón c.',
      },
    ],
    capstone: {
      fen: 'r1bqk2r/ppp2ppp/2n5/3n4/2BP4/5N2/PP1N1PPP/R2QK2R w KQkq - 0 10',
      botId: 'benjamin-franklin',
      playerColor: 'w',
      goalEn:
        'Use your active Italian development and central bishop to outplay Benjamin Franklin.',
      goalEs:
        'Aprovecha tu desarrollo activo en la Italiana y tu alfil central para superar a Benjamin Franklin.',
    },
  },

  // =========================================================================
  // 2. Knight Forks & Royal Double Attacks (n2, vs Leo Tolstoy)
  // =========================================================================
  {
    id: 'lesson-knight-forks',
    moduleId: 'n2',
    motif: 'knight-fork',
    difficultyElo: 950,
    titleEn: 'Knight forks and royal double attacks',
    titleEs: 'Tenedores de caballo y ataques dobles reales',
    summaryEn:
      'Spot royal family forks, choose the highest-value capture, and lure enemy kings onto fork squares.',
    summaryEs:
      'Detecta tenedores reales, elige la captura de mayor valor y atrae al rey rival a casillas de tenedor.',
    steps: [
      {
        id: 'fork-step-1',
        fen: 'r3kb1r/pp3ppp/3pq3/1N6/8/8/PP1Q1PPP/3R2K1 w kq - 0 1',
        orientation: 'w',
        promptEn:
          'Black left their king, queen, and rook aligned on knight-jump squares. Deliver the royal family fork.',
        promptEs:
          'Las negras dejaron su rey, dama y torre en casillas de salto de caballo. Ejecuta el tenedor real.',
        hintEn:
          'Look at the c7 square. Your knight on b5 can attack three heavy pieces at once.',
        hintEs:
          'Mira la casilla c7. Tu caballo en b5 puede atacar tres piezas pesadas a la vez.',
        highlightSquares: ['b5', 'c7', 'e8', 'e6', 'a8'],
        arrows: [{ from: 'b5', to: 'c7', color: 'accent' }],
        branches: [
          {
            uci: 'b5c7',
            grade: 'best',
            feedbackEn:
              'Devastating royal family fork! Nc7+ attacks the king on e8, queen on e6, and rook on a8 all at once.',
            feedbackEs:
              '¡Tenedor real devastador! Cc7+ ataca al rey en e8, la dama en e6 y la torre en a8 al mismo tiempo.',
            replyUci: 'e8d7',
            nextStepId: 'fork-step-2',
            arrows: [
              { from: 'c7', to: 'e8', color: 'gold' },
              { from: 'c7', to: 'e6', color: 'accent' },
            ],
          },
          {
            uci: 'd2c3',
            grade: 'playable',
            feedbackEn:
              'Playable! Qc3 eyes h8 and supports Nc7+, but Nc7+ right now wins the queen immediately with check.',
            feedbackEs:
              '¡Jugable! Dc3 apunta a h8 y apoya Cc7+, pero Cc7+ ahora mismo gana la dama al instante con jaque.',
            arrows: [
              { from: 'b5', to: 'c7', color: 'gold' },
              { from: 'c7', to: 'e6', color: 'accent' },
            ],
          },
          {
            uci: 'b5d6',
            grade: 'mistake',
            feedbackEn:
              'Grabbing the d6 pawn with check walks straight into Bxd6 and throws away your winning knight.',
            feedbackEs:
              'Capturar el peón de d6 con jaque cae directo en Axd6 y desperdicia tu caballo ganador.',
            refutationSan: 'Bxd6',
            arrows: [{ from: 'f8', to: 'd6', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Scan every L-shaped jump for your b5 knight. One square checks the king and hits the queen.',
        defaultMistakeEs:
          'Revisa cada salto en L de tu caballo en b5. Una casilla da jaque al rey y ataca a la dama.',
      },
      {
        id: 'fork-step-2',
        fen: '6rk/pp3p1p/2q5/5N2/6R1/1Q3P2/PP5P/7K w - - 0 1',
        orientation: 'w',
        promptEn:
          'The king is tucked on h8, one square away from a royal fork on e7. Use an attraction sacrifice first.',
        promptEs:
          'El rey está escondido en h8, a una casilla de un tenedor real en e7. Usa primero un sacrificio de atracción.',
        hintEn:
          'Capture on g8 with check to drag Black’s king onto the exact square your knight can fork.',
        hintEs:
          'Captura en g8 con jaque para arrastrar al rey negro justo a la casilla donde tu caballo hace tenedor.',
        highlightSquares: ['g4', 'g8', 'h8', 'c6'],
        arrows: [{ from: 'g4', to: 'g8', color: 'accent' }],
        branches: [
          {
            uci: 'g4g8',
            grade: 'best',
            feedbackEn:
              'Brilliant attraction! Rxg8+ forces Kxg8, pulling the king directly onto the Ne7+ fork square.',
            feedbackEs:
              '¡Atracción brillante! Txg8+ fuerza Rxg8, llevando al rey justo a la casilla del tenedor Ce7+.',
            replyUci: 'h8g8',
            nextStepId: 'fork-step-3',
            arrows: [{ from: 'f5', to: 'e7', color: 'gold' }],
          },
          {
            uci: 'b3d1',
            grade: 'playable',
            feedbackEn:
              'Playable! Qd1 stops Qc1+ and keeps control, but Rxg8+ wins Black’s queen on the spot.',
            feedbackEs:
              '¡Jugable! Dd1 frena Dc1+ y mantiene el control, pero Txg8+ gana la dama negra en el acto.',
            arrows: [
              { from: 'g4', to: 'g8', color: 'gold' },
              { from: 'f5', to: 'e7', color: 'accent' },
            ],
          },
          {
            uci: 'f5e7',
            grade: 'mistake',
            feedbackEn:
              'Wrong move order! Without check, Black ignores the queen attack and delivers back-rank mate with Qc1+.',
            feedbackEs:
              '¡Orden incorrecto! Sin jaque, las negras ignoran el ataque a la dama y dan mate en la primera fila con Dc1+.',
            refutationSan: 'Qc1+',
            arrows: [{ from: 'c6', to: 'c1', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Look for a forcing check that pulls Black’s king onto g8 so your knight forks king and queen.',
        defaultMistakeEs:
          'Busca un jaque forzado que atraiga al rey negro a g8 para que tu caballo ataque rey y dama.',
      },
      {
        id: 'fork-step-3',
        fen: '6k1/pp3p1p/2q5/5N2/8/1Q3P2/PP5P/7K w - - 0 2',
        orientation: 'w',
        promptEn:
          'Black’s king landed on g8. Finish the combination and win the queen with a royal fork.',
        promptEs:
          'El rey negro cayó en g8. Remata la combinación y gana la dama con un tenedor real.',
        hintEn:
          'Leap your knight from f5 to e7 with check on g8 and a direct attack on c6.',
        hintEs:
          'Salta con tu caballo de f5 a e7 dando jaque en g8 y atacando directamente c6.',
        highlightSquares: ['f5', 'e7', 'g8', 'c6'],
        arrows: [
          { from: 'f5', to: 'e7', color: 'accent' },
          { from: 'e7', to: 'c6', color: 'gold' },
        ],
        branches: [
          {
            uci: 'f5e7',
            grade: 'best',
            feedbackEn:
              'Clean finish! Ne7+ forks the king on g8 and queen on c6 with tempo, leaving White a full queen ahead.',
            feedbackEs:
              '¡Remate impecable! Ce7+ hace tenedor al rey en g8 y la dama en c6 con tiempo, dejando a las blancas con dama de más.',
            replyUci: 'g8f8',
            arrows: [{ from: 'e7', to: 'c6', color: 'accent' }],
          },
          {
            uci: 'b3c3',
            grade: 'playable',
            feedbackEn:
              'Playable, trading queens into a safe endgame, but Ne7+ wins Black’s queen outright.',
            feedbackEs:
              'Jugable, cambiando damas hacia un final seguro, pero Ce7+ gana la dama negra directamente.',
            arrows: [{ from: 'f5', to: 'e7', color: 'gold' }],
          },
          {
            uci: 'b3b7',
            grade: 'mistake',
            feedbackEn:
              'Capturing on b7 drops your own queen to Qxb7 and misses the winning fork.',
            feedbackEs:
              'Capturar en b7 pierde tu propia dama ante Dxb7 y deja escapar el tenedor ganador.',
            refutationSan: 'Qxb7',
            arrows: [{ from: 'c6', to: 'b7', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Check the king with your knight while attacking the queen on c6 at the same time.',
        defaultMistakeEs:
          'Da jaque al rey con tu caballo mientras atacas a la dama en c6 al mismo tiempo.',
      },
    ],
    capstone: {
      fen: 'r2q1rk1/ppp2pp1/2np1n1p/2b1p3/2B1P1bB/2NP1N2/PPP2PPP/R2Q1RK1 w - - 2 9',
      botId: 'leo-tolstoy',
      playerColor: 'w',
      goalEn:
        'Look for knight outposts and double-attack tactics to outplay Leo Tolstoy.',
      goalEs:
        'Busca puestos avanzados de caballo y tácticas de ataque doble para vencer a Leo Tolstoy.',
    },
  },

  // =========================================================================
  // 3. Absolute Pins & Skewers (n4, vs Alan Turing)
  // =========================================================================
  {
    id: 'lesson-pins-skewers',
    moduleId: 'n4',
    motif: 'pin-skewer',
    difficultyElo: 1100,
    titleEn: 'Absolute pins and skewers',
    titleEs: 'Clavadas absolutas y rayos X',
    summaryEn:
      'Freeze high-value pieces against the king, pile pressure onto pinned defenders, and win material with skewers.',
    summaryEs:
      'Inmoviliza piezas valiosas frente al rey, acumula presión sobre piezas clavadas y gana material con rayos X.',
    steps: [
      {
        id: 'pin-step-1',
        fen: 'r4rk1/pp4pp/4q3/8/8/1P6/P1PQBPPP/3R2K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'Black’s queen and king sit on the open a2-g8 diagonal. Lock down the queen with an absolute pin.',
        promptEs:
          'La dama y el rey negros están en la diagonal abierta a2-g8. Inmoviliza a la dama con una clavada absoluta.',
        hintEn:
          'Place your bishop on a square defended by the b3 pawn along the a2-g8 diagonal.',
        hintEs:
          'Coloca tu alfil en una casilla defendida por el peón de b3 en la diagonal a2-g8.',
        highlightSquares: ['e2', 'c4', 'e6', 'g8'],
        arrows: [
          { from: 'e2', to: 'c4', color: 'accent' },
          { from: 'c4', to: 'g8', color: 'gold' },
        ],
        branches: [
          {
            uci: 'e2c4',
            grade: 'best',
            feedbackEn:
              'Textbook absolute pin! Bc4 is protected by the b3 pawn, so Black’s queen cannot legally step off the diagonal.',
            feedbackEs:
              '¡Clavada absoluta de manual! Ac4 está protegido por el peón de b3, así que la dama negra no puede salir de la diagonal.',
            replyUci: 'e6c4',
            nextStepId: 'pin-step-2',
            arrows: [{ from: 'b3', to: 'c4', color: 'accent' }],
          },
          {
            uci: 'd1e1',
            grade: 'playable',
            feedbackEn:
              'Playable, activating your rook on the e-file, but Bc4 wins the black queen immediately via an absolute pin.',
            feedbackEs:
              'Jugable, activando tu torre en la columna e, pero Ac4 gana la dama negra de inmediato con una clavada absoluta.',
            arrows: [
              { from: 'e2', to: 'c4', color: 'gold' },
              { from: 'c4', to: 'g8', color: 'accent' },
            ],
          },
          {
            uci: 'e2g4',
            grade: 'mistake',
            feedbackEn:
              'Attacking the queen without a pin lets Black capture your undefended bishop with Qxg4.',
            feedbackEs:
              'Atacar la dama sin clavada permite que las negras capturen tu alfil sin defensa con Dxg4.',
            refutationSan: 'Qxg4',
            arrows: [{ from: 'e6', to: 'g4', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Look along the a2-g8 diagonal. Your bishop can pin the queen directly to the king.',
        defaultMistakeEs:
          'Observa la diagonal a2-g8. Tu alfil puede clavar la dama directamente contra el rey.',
      },
      {
        id: 'pin-step-2',
        fen: '5rk1/pp3npp/8/4P3/2B5/8/PP3PPP/3R2K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'Black’s knight on f7 is already pinned to the king. Pile up on the pinned piece to win it cleanly.',
        promptEs:
          'El caballo negro en f7 ya está clavado contra el rey. Acumula presión sobre la pieza clavada para ganarla.',
        hintEn:
          'Attack the pinned knight with a lower-value unit: push your e-pawn.',
        hintEs:
          'Ataca al caballo clavado con una pieza de menor valor: avanza tu peón e.',
        highlightSquares: ['e5', 'e6', 'f7'],
        arrows: [
          { from: 'e5', to: 'e6', color: 'accent' },
          { from: 'c4', to: 'g8', color: 'gold' },
        ],
        branches: [
          {
            uci: 'e5e6',
            grade: 'best',
            feedbackEn:
              'Classic principle: put pressure on the pinned piece! The e6 pawn attacks the paralyzed knight and wins a full piece.',
            feedbackEs:
              'Principio clásico: ¡presiona a la pieza clavada! El peón en e6 ataca al caballo paralizado y gana una pieza limpia.',
            replyUci: 'g8h8',
            nextStepId: 'pin-step-3',
            arrows: [{ from: 'e6', to: 'f7', color: 'accent' }],
          },
          {
            uci: 'd1d7',
            grade: 'playable',
            feedbackEn:
              'Playable, adding rook pressure against f7, but pushing e6 attacks the pinned knight with a pawn and wins faster.',
            feedbackEs:
              'Jugable, sumando presión de torre sobre f7, pero avanzar e6 ataca al caballo clavado con un peón y gana más rápido.',
            arrows: [
              { from: 'e5', to: 'e6', color: 'gold' },
              { from: 'e6', to: 'f7', color: 'accent' },
            ],
          },
          {
            uci: 'c4f7',
            grade: 'mistake',
            feedbackEn:
              'Trading immediately with Bxf7+ relieves the pin and lets Black equalize after Rxf7.',
            feedbackEs:
              'Cambiar de inmediato con Axf7+ alivia la clavada y deja que las negras igualen tras Txf7.',
            refutationSan: 'Rxf7',
            arrows: [{ from: 'f8', to: 'f7', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Do not trade off the pinning bishop. Add a new attacker to the pinned f7 knight.',
        defaultMistakeEs:
          'No cambies el alfil que clava. Añade un nuevo atacante sobre el caballo clavado en f7.',
      },
      {
        id: 'pin-step-3',
        fen: '8/r3k3/1p4p1/8/8/7R/5PPP/6K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'Now spot the reverse of a pin: Black’s king stands in front of their rook on the 7th rank. Deliver a winning skewer.',
        promptEs:
          'Ahora detecta lo inverso a la clavada: el rey negro está delante de su torre en la séptima fila. Ejecuta un ataque de rayos X ganador.',
        hintEn:
          'Check the king from the far side of the 7th rank so it must step aside and expose the rook on a7.',
        hintEs:
          'Da jaque al rey desde el extremo de la séptima fila para obligarlo a apartarse y dejar expuesta la torre de a7.',
        highlightSquares: ['h3', 'h7', 'e7', 'a7'],
        arrows: [
          { from: 'h3', to: 'h7', color: 'accent' },
          { from: 'h7', to: 'a7', color: 'gold' },
        ],
        branches: [
          {
            uci: 'h3h7',
            grade: 'best',
            feedbackEn:
              'Decisive skewer! Rh7+ forces Black’s king off the 7th rank and wins the rook on a7 on the next move.',
            feedbackEs:
              '¡Rayos X decisivos! Th7+ obliga al rey negro a abandonar la séptima fila y gana la torre de a7 en la siguiente jugada.',
            replyUci: 'e7f6',
            arrows: [{ from: 'h7', to: 'a7', color: 'accent' }],
          },
          {
            uci: 'g2g3',
            grade: 'playable',
            feedbackEn:
              'Playable, creating luft for your king, but Rh7+ skewers the king and wins the rook on a7 right now.',
            feedbackEs:
              'Jugable, creando aire para tu rey, pero Th7+ atraviesa al rey y gana la torre de a7 ahora mismo.',
            arrows: [
              { from: 'h3', to: 'h7', color: 'gold' },
              { from: 'h7', to: 'a7', color: 'accent' },
            ],
          },
          {
            uci: 'h3h6',
            grade: 'mistake',
            feedbackEn:
              'Leaving the first rank unguarded without check walks directly into back-rank checkmate with Ra1#.',
            feedbackEs:
              'Dejar la primera fila sin defensa ni jaque permite el mate del pasillo inmediato con Ta1#.',
            refutationSan: 'Ra1#',
            arrows: [{ from: 'a7', to: 'a1', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Use your rook to check Black’s king along the 7th rank and skewer the rook behind it.',
        defaultMistakeEs:
          'Usa tu torre para dar jaque al rey negro por la séptima fila y atacar por rayos X la torre que está detrás.',
      },
    ],
    capstone: {
      fen: 'r1bq1rk1/pp1nbppp/2p1p3/3n2B1/2BP4/2N1PN2/PP3PPP/2RQK2R w K - 1 10',
      botId: 'alan-turing',
      playerColor: 'w',
      goalEn:
        'Exploit pins along the open diagonals and c-file to outcalculate Alan Turing.',
      goalEs:
        'Explota las clavadas en las diagonales abiertas y la columna c para superar en cálculo a Alan Turing.',
    },
  },

  // =========================================================================
  // 4. Back-Rank Tactics & Creating Luft (n1, vs Napoleon Bonaparte)
  // =========================================================================
  {
    id: 'lesson-back-rank-luft',
    moduleId: 'n1',
    motif: 'back-rank',
    difficultyElo: 900,
    titleEn: 'Back-rank tactics and creating luft',
    titleEs: 'Táctica del pasillo y creación de aire',
    summaryEn:
      'Deliver back-rank mates, deflect overloaded defenders, and create king luft before launching your attack.',
    summaryEs:
      'Ejecuta mates del pasillo, desvía defensores sobrecargados y crea un respiro para tu rey antes de atacar.',
    steps: [
      {
        id: 'backrank-step-1',
        fen: '6k1/p4ppp/8/r7/1n6/8/P4PPP/2RR2K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'Black’s pawns trap their own king on the 8th rank with no back-rank defender. Deliver checkmate in one.',
        promptEs:
          'Los propios peones negros encierran a su rey en la octava fila sin defensores. Da jaque mate en una jugada.',
        hintEn:
          'Infiltrate the 8th rank with one of your rooks to seal the back rank.',
        hintEs:
          'Invade la octava fila con una de tus torres para sellar el pasillo.',
        highlightSquares: ['d1', 'd8', 'g8'],
        arrows: [{ from: 'd1', to: 'd8', color: 'accent' }],
        branches: [
          {
            uci: 'd1d8',
            grade: 'best',
            feedbackEn:
              'Clean back-rank checkmate! Black’s own pawns block every escape square on the 7th rank.',
            feedbackEs:
              '¡Mate del pasillo impecable! Los propios peones negros bloquean todas las casillas de escape en la séptima fila.',
            nextStepId: 'backrank-step-2',
            arrows: [{ from: 'd8', to: 'g8', color: 'accent' }],
          },
          {
            uci: 'h2h3',
            grade: 'playable',
            feedbackEn:
              'Playable and safe, giving your own king luft, but Rd8# delivers checkmate immediately.',
            feedbackEs:
              'Jugable y segura, dando aire a tu rey, pero Td8# da jaque mate de inmediato.',
            arrows: [{ from: 'd1', to: 'd8', color: 'gold' }],
          },
          {
            uci: 'c1c5',
            grade: 'mistake',
            feedbackEn:
              'Putting your rook on c5 blunders it to Rxc5 when you had checkmate in one on the 8th rank.',
            feedbackEs:
              'Colocar tu torre en c5 la regala ante Txc5 cuando tenías jaque mate en una en la octava fila.',
            refutationSan: 'Rxc5',
            arrows: [{ from: 'a5', to: 'c5', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Look all the way up the open files. Black’s back rank is completely undefended.',
        defaultMistakeEs:
          'Mira hasta el fondo de las columnas abiertas. La última fila negra está completamente indefensa.',
      },
      {
        id: 'backrank-step-2',
        fen: '3r2k1/pp3ppp/8/2q5/4Q3/8/PP3PPP/4R1K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'Black’s rook on d8 guards the back rank, but your queen and rook line up on the e-file. Deflect the defender.',
        promptEs:
          'La torre negra en d8 vigila la última fila, pero tu dama y torre apuntan a la columna e. Desvía al defensor.',
        hintEn:
          'Sacrifice your queen on e8 so Black’s rook must capture it and allow Rxe8#.',
        hintEs:
          'Sacrifica tu dama en e8 para que la torre negra deba capturarla y permita Txe8#.',
        highlightSquares: ['e4', 'e8', 'd8', 'e1'],
        arrows: [
          { from: 'e4', to: 'e8', color: 'accent' },
          { from: 'e1', to: 'e8', color: 'gold' },
        ],
        branches: [
          {
            uci: 'e4e8',
            grade: 'best',
            feedbackEn:
              'Brilliant deflection sacrifice! Qe8+ forces Rxe8, leaving White with unstoppable checkmate via Rxe8#.',
            feedbackEs:
              '¡Brillante sacrificio de desviación! De8+ fuerza Txe8, dejando a las blancas un mate imparable con Txe8#.',
            replyUci: 'd8e8',
            nextStepId: 'backrank-step-3',
            arrows: [{ from: 'e1', to: 'e8', color: 'accent' }],
          },
          {
            uci: 'e4b7',
            grade: 'playable',
            feedbackEn:
              'Playable, winning a pawn, but Qe8+ forces checkmate in two moves right now.',
            feedbackEs:
              'Jugable, ganando un peón, pero De8+ fuerza el jaque mate en dos jugadas ahora mismo.',
            arrows: [{ from: 'e4', to: 'e8', color: 'gold' }],
          },
          {
            uci: 'e1d1',
            grade: 'mistake',
            feedbackEn:
              'Moving the rook to d1 drops it straight to Rxd1+ with a decisive counterattack.',
            feedbackEs:
              'Mover la torre a d1 la pierde directo ante Txd1+ con un contraataque decisivo.',
            refutationSan: 'Rxd1+',
            arrows: [{ from: 'd8', to: 'd1', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Your queen and rook form a battery on the e-file. Overload the d8 rook with a check on e8.',
        defaultMistakeEs:
          'Tu dama y torre forman una batería en la columna e. Sobrecarga a la torre de d8 con jaque en e8.',
      },
      {
        id: 'backrank-step-3',
        fen: '6k1/pR3pp1/7p/5N2/2r5/8/P4PPP/6K1 w - - 0 1',
        orientation: 'w',
        promptEn:
          'You are up a full knight, but Black threatens Rc1#. Create safe luft for your king before grabbing material.',
        promptEs:
          'Tienes un caballo de más, pero las negras amenazan Tc1#. Crea un aire seguro para tu rey antes de capturar material.',
        hintEn:
          'Push your h-pawn one square to open an escape square on h2 without weakening the f3 and g3 squares.',
        hintEs:
          'Avanza tu peón h una casilla para abrir una salida en h2 sin debilitar las casillas f3 y g3.',
        highlightSquares: ['h2', 'h3', 'g1', 'c4'],
        arrows: [{ from: 'h2', to: 'h3', color: 'accent' }],
        branches: [
          {
            uci: 'h2h3',
            grade: 'best',
            feedbackEn:
              'Smart prophylaxis! h3 creates luft on h2, neutralizes Rc1#, and preserves your extra knight advantage cleanly.',
            feedbackEs:
              '¡Profilaxis inteligente! h3 crea aire en h2, neutraliza Tc1# y conserva limpia tu ventaja de caballo de más.',
            replyUci: 'c4a4',
            arrows: [{ from: 'g1', to: 'h2', color: 'accent' }],
          },
          {
            uci: 'g2g3',
            grade: 'playable',
            feedbackEn:
              'Playable! g3 also stops Rc1#, though h3 creates luft without weakening the f3 and h3 light squares.',
            feedbackEs:
              '¡Jugable! g3 también frena Tc1#, pero h3 crea aire sin debilitar las casillas claras f3 y h3.',
            arrows: [{ from: 'h2', to: 'h3', color: 'gold' }],
          },
          {
            uci: 'b7a7',
            grade: 'mistake',
            feedbackEn:
              'Greedy pawn grabbing! Ignoring the back rank allows Black to deliver instant checkmate with Rc1#.',
            feedbackEs:
              '¡Demasiada codicia por un peón! Ignorar la primera fila permite que las negras den mate inmediato con Tc1#.',
            refutationSan: 'Rc1#',
            arrows: [{ from: 'c4', to: 'c1', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Always check your opponent’s threats first. Give your king an escape square on the 2nd rank.',
        defaultMistakeEs:
          'Revisa siempre primero las amenazas del rival. Dale a tu rey una casilla de escape en la segunda fila.',
      },
    ],
    capstone: {
      fen: '2rr2k1/pp3ppp/2n1p3/3q4/3P4/2P2N2/PP2QPPP/2RR2K1 w - - 0 1',
      botId: 'napoleon-bonaparte',
      playerColor: 'w',
      goalEn:
        'Protect your own back rank while seizing the open files against Napoleon Bonaparte.',
      goalEs:
        'Protege tu propia última fila mientras dominas las columnas abiertas frente a Napoleon Bonaparte.',
    },
  },

  // =========================================================================
  // 5. Counterattacking Patterns & Center Breaks (n5, vs Stanley Kubrick)
  // =========================================================================
  {
    id: 'lesson-sicilian-tactics',
    moduleId: 'n5',
    motif: 'center-break',
    difficultyElo: 1350,
    titleEn: 'Counterattacking patterns and center breaks',
    titleEs: 'Patrones de contraataque y rupturas centrales',
    summaryEn:
      'Master Sicilian Defense counterplay as Black: trade a flank pawn for the center, strike with d5, and unleash Rxc3.',
    summaryEs:
      'Domina el contrajuego de la Defensa Siciliana con negras: cambia un peón lateral por el centro, golpea con d5 y desata Txc3.',
    steps: [
      {
        id: 'sicilian-step-1',
        fen: 'rnbqkbnr/pp2pppp/3p4/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3',
        orientation: 'b',
        promptEn:
          'White opened the center with 3. d4. Trade your wing c-pawn for White’s central d-pawn to open the c-file.',
        promptEs:
          'Las blancas abrieron el centro con 3. d4. Cambia tu peón lateral c por el peón central d para abrir la columna c.',
        hintEn:
          'Capture on d4 with your c5 pawn so Black gains a long-term central pawn majority.',
        hintEs:
          'Captura en d4 con tu peón de c5 para que las negras obtengan mayoría de peones centrales.',
        highlightSquares: ['c5', 'd4'],
        arrows: [{ from: 'c5', to: 'd4', color: 'accent' }],
        branches: [
          {
            uci: 'c5d4',
            grade: 'best',
            feedbackEn:
              'Core Sicilian principle! cxd4 trades a flank pawn for a central pawn and opens the semi-open c-file for your rooks.',
            feedbackEs:
              '¡Principio esencial de la Siciliana! cxd4 cambia un peón lateral por uno central y abre la columna semiabierta c para tus torres.',
            replyUci: 'f3d4',
            nextStepId: 'sicilian-step-2',
            arrows: [{ from: 'c8', to: 'c1', color: 'gold' }],
          },
          {
            uci: 'g8f6',
            grade: 'playable',
            feedbackEn:
              'Playable, pressuring e4 right away, though cxd4 immediately secures the structural imbalance and opens the c-file.',
            feedbackEs:
              'Jugable, presionando e4 de inmediato, aunque cxd4 asegura al instante el desequilibrio estructural y abre la columna c.',
            arrows: [{ from: 'c5', to: 'd4', color: 'gold' }],
          },
          {
            uci: 'c5c4',
            grade: 'mistake',
            feedbackEn:
              'Pushing past with c4 drops a pawn for free to Bxc4 and speeds up White’s development.',
            feedbackEs:
              'Avanzar de largo con c4 regala un peón ante Axc4 y acelera el desarrollo blanco.',
            refutationSan: 'Bxc4',
            arrows: [{ from: 'f1', to: 'c4', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Do not let White keep both central pawns. Trade your c5 pawn for White’s d4 pawn.',
        defaultMistakeEs:
          'No dejes que las blancas conserven ambos peones centrales. Cambia tu peón de c5 por el peón de d4.',
      },
      {
        id: 'sicilian-step-2',
        fen: 'r1bq1rk1/pp1p1ppp/2n1pn2/8/1bBNP3/2N5/PPP2PPP/R1BQR1K1 b - - 5 8',
        orientation: 'b',
        promptEn:
          'Your pieces are developed and castled. Unleash the thematic central break to challenge e4 and the c4 bishop.',
        promptEs:
          'Tus piezas están desarrolladas y enrocadas. Desata la ruptura central temática para desafiar e4 y al alfil de c4.',
        hintEn:
          'Advance your d-pawn two squares to strike the center with tempo against Bc4.',
        hintEs:
          'Avanza tu peón d dos casillas para golpear el centro con ganancia de tiempo contra Ac4.',
        highlightSquares: ['d7', 'd5', 'c4', 'e4'],
        arrows: [
          { from: 'd7', to: 'd5', color: 'accent' },
          { from: 'd5', to: 'c4', color: 'gold' },
        ],
        branches: [
          {
            uci: 'd7d5',
            grade: 'best',
            feedbackEn:
              'Thematic Sicilian liberation! d5 strikes the center with tempo against both e4 and the c4 bishop.',
            feedbackEs:
              '¡Liberación temática de la Siciliana! d5 golpea el centro con tiempo contra e4 y el alfil de c4.',
            replyUci: 'e4d5',
            nextStepId: 'sicilian-step-3',
            arrows: [{ from: 'e6', to: 'd5', color: 'accent' }],
          },
          {
            uci: 'b4c3',
            grade: 'playable',
            feedbackEn:
              'Playable, damaging White’s queenside pawns, but d5 immediately seizes central initiative against e4 and Bc4.',
            feedbackEs:
              'Jugable, dañando los peones del flanco de dama blanco, pero d5 toma de inmediato la iniciativa central contra e4 y Ac4.',
            arrows: [
              { from: 'd7', to: 'd5', color: 'gold' },
              { from: 'd5', to: 'c4', color: 'accent' },
            ],
          },
          {
            uci: 'f6g4',
            grade: 'mistake',
            feedbackEn:
              'Jumping to g4 leaves your knight undefended and loses it immediately to Qxg4.',
            feedbackEs:
              'Saltar a g4 deja tu caballo sin defensa y lo pierde de inmediato ante Dxg4.',
            refutationSan: 'Qxg4',
            arrows: [{ from: 'd1', to: 'g4', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Look for a pawn break that frees your position and hits two White targets in the center.',
        defaultMistakeEs:
          'Busca una ruptura de peón que libere tu posición y ataque dos objetivos blancos en el centro.',
      },
      {
        id: 'sicilian-step-3',
        fen: '2r2rk1/pp2ppbp/3pbnp1/q6P/3BP1P1/2N2P2/PPPQ4/1K1R1B1R b - - 0 14',
        orientation: 'b',
        promptEn:
          'Opposite-side castling race! Unleash the iconic Sicilian Dragon exchange sacrifice to shatter White’s king shelter.',
        promptEs:
          '¡Carrera con enroques opuestos! Desata el icónico sacrificio de calidad del Dragón para destrozar el escudo del rey blanco.',
        hintEn:
          'Eliminate the knight on c3 with your c-file rook to expose White’s king on b1.',
        hintEs:
          'Elimina el caballo de c3 con tu torre de la columna c para exponer al rey blanco en b1.',
        highlightSquares: ['c8', 'c3', 'a2', 'b1'],
        arrows: [
          { from: 'c8', to: 'c3', color: 'accent' },
          { from: 'a5', to: 'a2', color: 'gold' },
        ],
        branches: [
          {
            uci: 'c8c3',
            grade: 'best',
            feedbackEn:
              'Iconic Sicilian blow! Rxc3 rips open the queenside pawns and unleashes Qa5, Bg7, and Be6 straight at White’s king.',
            feedbackEs:
              '¡Golpe icónico de la Siciliana! Txc3 destroza los peones del flanco de dama y lanza Da5, Ag7 y Ae6 directo contra el rey blanco.',
            replyUci: 'b2c3',
            arrows: [{ from: 'a5', to: 'a2', color: 'accent' }],
          },
          {
            uci: 'b7b5',
            grade: 'playable',
            feedbackEn:
              'Playable, pushing the queenside pawn storm, but Rxc3 strikes right now before White opens the h-file.',
            feedbackEs:
              'Jugable, impulsando la tormenta de peones en el flanco de dama, pero Txc3 golpea ahora antes de que las blancas abran la columna h.',
            arrows: [{ from: 'c8', to: 'c3', color: 'gold' }],
          },
          {
            uci: 'f6h5',
            grade: 'mistake',
            feedbackEn:
              'Capturing on h5 lets White play Bxg7, eliminating your precious Dragon bishop and opening lines to your king.',
            feedbackEs:
              'Capturar en h5 permite que las blancas jueguen Axg7, eliminando tu valioso alfil del Dragón y abriendo líneas contra tu rey.',
            refutationSan: 'Bxg7',
            arrows: [{ from: 'd4', to: 'g7', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Time is everything in opposite-side castling. Strike the c3 defender with your rook on the c-file.',
        defaultMistakeEs:
          'El tiempo lo es todo con enroques opuestos. Golpea al defensor de c3 con tu torre de la columna c.',
      },
    ],
    capstone: {
      fen: 'r2q1rk1/pp1bppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/1K1R1B1R b - - 6 10',
      botId: 'stanley-kubrick',
      playerColor: 'b',
      goalEn:
        'Generate sharp c-file counterplay and central breaks as Black against Stanley Kubrick.',
      goalEs:
        'Genera contrajuego agudo en la columna c y rupturas centrales con negras frente a Stanley Kubrick.',
    },
  },

  // =========================================================================
  // 6. Active Rooks & Passed Pawn Endgames (n6, vs Marcel Duchamp)
  // =========================================================================
  {
    id: 'lesson-rook-endgames',
    moduleId: 'n6',
    motif: 'rook-endgame',
    difficultyElo: 1450,
    titleEn: 'Active rooks and passed pawn endgames',
    titleEs: 'Torres activas y finales de peón pasado',
    summaryEn:
      'Apply the Tarrasch rule behind passed pawns, cut off the enemy king, and build the winning Lucena bridge.',
    summaryEs:
      'Aplica la regla de Tarrasch detrás de los peones pasados, corta al rey rival y construye el puente ganador de Lucena.',
    steps: [
      {
        id: 'rook-step-1',
        fen: '1r6/5ppp/5k2/P7/3K4/8/5PPP/2R5 w - - 0 1',
        orientation: 'w',
        promptEn:
          'You have a dangerous passed a-pawn. Follow the Tarrasch rule and place your rook on its most active square.',
        promptEs:
          'Tienes un peligroso peón pasado en la columna a. Sigue la regla de Tarrasch y coloca tu torre en su casilla más activa.',
        hintEn:
          'Rooks belong behind passed pawns so their scope grows as the pawn advances toward promotion.',
        hintEs:
          'Las torres van detrás de los peones pasados para que su alcance crezca a medida que el peón avanza hacia la coronación.',
        highlightSquares: ['c1', 'a1', 'a5'],
        arrows: [
          { from: 'c1', to: 'a1', color: 'accent' },
          { from: 'a1', to: 'a8', color: 'gold' },
        ],
        branches: [
          {
            uci: 'c1a1',
            grade: 'best',
            feedbackEn:
              'Textbook Tarrasch rule! Ra1 supports your passed pawn from behind all the way to a8 while keeping maximum rook activity.',
            feedbackEs:
              '¡Regla de Tarrasch de manual! Ta1 apoya tu peón pasado desde atrás hasta a8 manteniendo la máxima actividad de la torre.',
            replyUci: 'f6e6',
            nextStepId: 'rook-step-2',
            arrows: [{ from: 'a5', to: 'a8', color: 'accent' }],
          },
          {
            uci: 'a5a6',
            grade: 'playable',
            feedbackEn:
              'Playable, pushing the pawn forward, but Ra1 first gets behind the passed pawn before Black can blockade on a8.',
            feedbackEs:
              'Jugable, avanzando el peón, pero Ta1 se coloca primero detrás del peón pasado antes de que las negras bloqueen en a8.',
            arrows: [
              { from: 'c1', to: 'a1', color: 'gold' },
              { from: 'a1', to: 'a8', color: 'accent' },
            ],
          },
          {
            uci: 'd4c5',
            grade: 'mistake',
            feedbackEn:
              'Stepping onto the c-file lets Black play Rc8+, skewering your king and winning your c1 rook.',
            feedbackEs:
              'Entrar en la columna c permite que las negras jueguen Tc8+, atravesando tu rey y ganando tu torre de c1.',
            refutationSan: 'Rc8+',
            arrows: [{ from: 'b8', to: 'c8', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Think about the Tarrasch rule: place your rook directly behind your passed a-pawn.',
        defaultMistakeEs:
          'Recuerda la regla de Tarrasch: coloca tu torre directamente detrás de tu peón pasado de la columna a.',
      },
      {
        id: 'rook-step-2',
        fen: '8/3r1k2/8/2KP4/8/8/8/7R w - - 0 1',
        orientation: 'w',
        promptEn:
          'Black’s king wants to step to e7 and blockade your passed d-pawn. Cut off the enemy king along a file first.',
        promptEs:
          'El rey negro quiere ir a e7 para bloquear tu peón pasado d. Corta primero el paso al rey enemigo en una columna.',
        hintEn:
          'Move your rook to the e-file so Black’s king is stranded on the kingside.',
        hintEs:
          'Lleva tu torre a la columna e para que el rey negro quede aislado en el flanco de rey.',
        highlightSquares: ['h1', 'e1', 'f7'],
        arrows: [
          { from: 'h1', to: 'e1', color: 'accent' },
          { from: 'e1', to: 'e8', color: 'gold' },
        ],
        branches: [
          {
            uci: 'h1e1',
            grade: 'best',
            feedbackEn:
              'Masterful endgame technique! Re1 cuts off Black’s king on the f-file so it can never join the defense against your d-pawn.',
            feedbackEs:
              '¡Técnica magistral de finales! Te1 corta al rey negro en la columna f para que nunca pueda ayudar a frenar tu peón d.',
            replyUci: 'd7c7',
            nextStepId: 'rook-step-3',
            arrows: [{ from: 'e1', to: 'e8', color: 'accent' }],
          },
          {
            uci: 'd5d6',
            grade: 'playable',
            feedbackEn:
              'Playable, pushing the passed pawn, though Re1 cuts off Black’s king first so Ke6 is never possible.',
            feedbackEs:
              'Jugable, avanzando el peón pasado, pero Te1 corta primero al rey negro para que Re6 nunca sea posible.',
            arrows: [
              { from: 'h1', to: 'e1', color: 'gold' },
              { from: 'e1', to: 'e8', color: 'accent' },
            ],
          },
          {
            uci: 'c5b6',
            grade: 'mistake',
            feedbackEn:
              'Abandoning the d5 pawn drops it immediately to Rxd5 and throws away the win.',
            feedbackEs:
              'Abandonar el peón de d5 lo pierde al instante ante Txd5 y deja escapar la victoria.',
            refutationSan: 'Rxd5',
            arrows: [{ from: 'd7', to: 'd5', color: 'coral' }],
          },
        ],
        defaultMistakeEn:
          'Before rushing the pawn, use your rook to build a vertical barrier on the e-file.',
        defaultMistakeEs:
          'Antes de apresurar el peón, usa tu torre para levantar una barrera vertical en la columna e.',
      },
      {
        id: 'rook-step-3',
        fen: '4K3/4P1k1/8/8/8/8/r7/5R2 w - - 0 1',
        orientation: 'w',
        promptEn:
          'The classic Lucena position! Your king blocks your own e7 pawn. Build the 4th-rank bridge before stepping out.',
        promptEs:
          '¡La clásica posición de Lucena! Tu rey bloquea su propio peón de e7. Construye el puente en la cuarta fila antes de salir.',
        hintEn:
          'Lift your rook to the 4th rank on the f-file so it can later interpose on e4 against checks.',
        hintEs:
          'Sube tu torre a la cuarta fila en la columna f para que después pueda interponerse en e4 contra los jaques.',
        highlightSquares: ['f1', 'f4', 'e4', 'e7'],
        arrows: [
          { from: 'f1', to: 'f4', color: 'accent' },
          { from: 'f4', to: 'e4', color: 'gold' },
        ],
        branches: [
          {
            uci: 'f1f4',
            grade: 'best',
            feedbackEn:
              'You built the Lucena bridge! Now your king can march out via d7-e6-d6-e5 and shield checks with Re4 to promote.',
            feedbackEs:
              '¡Construiste el puente de Lucena! Ahora tu rey puede salir por d7-e6-d6-e5 y cubrir los jaques con Te4 para coronar.',
            replyUci: 'a2e2',
            arrows: [{ from: 'f4', to: 'e4', color: 'accent' }],
          },
          {
            uci: 'f1g1',
            grade: 'playable',
            feedbackEn:
              'Playable! Rg1+ pushes Black’s king further away, though Rf4 builds the winning Lucena bridge immediately.',
            feedbackEs:
              '¡Jugable! Tg1+ aleja aún más al rey negro, pero Tf4 construye de inmediato el puente ganador de Lucena.',
            arrows: [
              { from: 'f1', to: 'f4', color: 'gold' },
              { from: 'f4', to: 'e4', color: 'accent' },
            ],
          },
          {
            uci: 'e8d7',
            grade: 'mistake',
            feedbackEn:
              'Stepping out too early lets Black harass your king with Rd2+ because the 4th-rank bridge is not ready yet.',
            feedbackEs:
              'Salir demasiado pronto permite que las negras acosen a tu rey con Td2+ porque el puente de la cuarta fila aún no está listo.',
            refutationSan: 'Rd2+',
            arrows: [
              { from: 'a2', to: 'd2', color: 'coral' },
              { from: 'd2', to: 'd7', color: 'coral' },
            ],
          },
        ],
        defaultMistakeEn:
          'Prepare the bridge first. Place your rook on the 4th rank so it can block vertical checks later.',
        defaultMistakeEs:
          'Prepara primero el puente. Coloca tu torre en la cuarta fila para bloquear después los jaques verticales.',
      },
    ],
    capstone: {
      fen: '3r2k1/p4ppp/1p6/3P4/8/6P1/PP3P1P/2R3K1 w - - 0 1',
      botId: 'marcel-duchamp',
      playerColor: 'w',
      goalEn:
        'Activate your rook and push your passed d-pawn to victory against Marcel Duchamp.',
      goalEs:
        'Activa tu torre y lleva tu peón pasado d hasta la victoria frente a Marcel Duchamp.',
    },
  },
];

const LESSON_MAP = new Map<string, InteractiveLesson>(
  INTERACTIVE_LESSONS.map((lesson) => [lesson.id, lesson]),
);

/** Returns an interactive lesson by ID, or undefined if not found. */
export function getInteractiveLessonById(
  id: string,
): InteractiveLesson | undefined {
  return LESSON_MAP.get(id);
}

/** Returns all interactive lessons linked to a specific RoadmapNode moduleId. */
export function getInteractiveLessonsByModule(
  moduleId: string,
): InteractiveLesson[] {
  return INTERACTIVE_LESSONS.filter((lesson) => lesson.moduleId === moduleId);
}
