import type { Locale } from '../../core/storage/types';
import type {
  BotDialogueEvent,
  BotPackDefinition,
  BotProfile,
  BotTier,
  BotTierMeta,
} from './types';

export const HISTORICAL_BOT_PACK_ID = 'historical-core';

export const BOT_TIERS: readonly BotTierMeta[] = [
  {
    id: 'salon',
    eloRange: [1000, 1400],
    accentToken: 'coral',
    label: {
      en: 'Salon',
      es: 'Salón',
    },
    description: {
      en: 'Lively parlor challengers with bold instincts and human inaccuracies.',
      es: 'Rivales de salón con instinto audaz e imprecisiones humanas.',
    },
  },
  {
    id: 'club',
    eloRange: [1300, 1700],
    accentToken: 'forest',
    label: {
      en: 'Club',
      es: 'Club',
    },
    description: {
      en: 'Sharp thinkers, writers, and pioneers with distinct tactical habits.',
      es: 'Pensadores, escritores y pioneros con hábitos tácticos propios.',
    },
  },
  {
    id: 'strategist',
    eloRange: [1720, 1920],
    accentToken: 'gold',
    label: {
      en: 'Strategist',
      es: 'Estratega',
    },
    description: {
      en: 'Relentless planners who punish drift and press every initiative.',
      es: 'Planificadores incansables que castigan errores y presionan la iniciativa.',
    },
  },
  {
    id: 'master',
    eloRange: [1960, 2430],
    accentToken: 'gold',
    label: {
      en: 'Master',
      es: 'Maestro',
    },
    description: {
      en: 'Tournament-caliber minds who blend deep calculation with endgame precision.',
      es: 'Mentes de torneo que combinan cálculo profundo y precisión en finales.',
    },
  },
];

export const HISTORICAL_BOTS: readonly BotProfile[] = [
  // =========================================================================
  // SALON TIER (1000-1400)
  // =========================================================================
  {
    id: 'marie-antoinette',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Marie Antoinette',
    era: '1755-1793',
    estimatedElo: 1100,
    eloRange: [1000, 1200],
    tier: 'salon',
    initials: 'MA',
    accentToken: 'coral',
    openingBookId: 'salon-casual',
    style: {
      searchDepth: 6,
      multiPV: 8,
      targetAcpl: 115,
      maxBlunderCp: 320,
      blunderRate: 0.16,
      softmaxTemp: 1.05,
      traits: {
        aggression: 0.35,
        tacticalSharpness: 0.15,
        exchangeAppetite: -0.2,
        positionalControl: -0.35,
        endgamePrecision: -0.5,
        contempt: 0.3,
      },
      timingMs: {
        book: 420,
        recapture: 480,
        normal: 920,
        complex: 1650,
      },
    },
    copy: {
      en: {
        tagline: 'Courtly flair and bold queen sorties',
        bio: 'A fixture of the candlelit Versailles salons, Marie Antoinette plays for drama and elegance rather than quiet prophylaxis. Expect ambitious piece leaps and open lines.',
        openingLines: [
          'Shall we open the court with a graceful gambit?',
          'At Versailles, dull openings are quickly forgotten.',
          'Let the queen lead the promenade across the board.',
        ],
        blunderLines: [
          'Oh dear, that pawn was far more loyal than I realized.',
          'A slight misstep in the choreography. Carry on!',
        ],
        brilliantLines: [
          'A flourish worthy of the Hall of Mirrors!',
          'Even the court skeptics must applaud that combination.',
        ],
        winLines: [
          'Checkmate, with full royal etiquette.',
          'Splendid game! Perhaps another round over tea?',
        ],
        lossLines: [
          'A merciless coup on the board. Well played!',
          'You dismantled my court with admirable poise.',
        ],
      },
      es: {
        tagline: 'Elegancia cortesana y audaces salidas de dama',
        bio: 'Habitual de los salones de Versalles, María Antonieta juega buscando brillo y dramatismo antes que profilaxis silenciosa. Espera saltos ambiciosos y líneas abiertas.',
        openingLines: [
          '¿Abrimos la corte con un gambito elegante?',
          'En Versalles, las aperturas aburridas se olvidan pronto.',
          'Que la dama guíe el paseo por el tablero.',
        ],
        blunderLines: [
          'Vaya, ese peón era más importante de lo que pensaba.',
          'Un pequeño tropiezo en la coreografía. ¡Sigamos!',
        ],
        brilliantLines: [
          '¡Un remate digno de la Galería de los Espejos!',
          'Hasta los críticos de la corte aplaudirían esa jugada.',
        ],
        winLines: [
          'Jaque mate con toda la etiqueta real.',
          '¡Espléndida partida! ¿Jugamos otra ronda con té?',
        ],
        lossLines: [
          'Un golpe impecable sobre el tablero. ¡Bien jugado!',
          'Has desarmado mi corte con gran aplomo.',
        ],
      },
    },
  },
  {
    id: 'winston-churchill',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Winston Churchill',
    era: '1874-1965',
    estimatedElo: 1300,
    eloRange: [1200, 1400],
    tier: 'salon',
    initials: 'WC',
    accentToken: 'forest',
    openingBookId: 'classical-solid',
    style: {
      searchDepth: 6,
      multiPV: 8,
      targetAcpl: 88,
      maxBlunderCp: 240,
      blunderRate: 0.11,
      softmaxTemp: 0.88,
      traits: {
        aggression: 0.25,
        tacticalSharpness: 0.2,
        exchangeAppetite: 0.15,
        positionalControl: 0.4,
        endgamePrecision: 0.1,
        contempt: 0.65,
      },
      timingMs: {
        book: 480,
        recapture: 520,
        normal: 1080,
        complex: 2050,
      },
    },
    copy: {
      en: {
        tagline: 'Stubborn defense and iron counterpunches',
        bio: 'Winston Churchill refuses to resign a tough position and defends every central square like a fortress. Break through his lines if you can, because he will counterattack the moment you overreach.',
        openingLines: [
          'We shall defend the center, whatever the cost may be.',
          'A steady opening lays the groundwork for victory.',
          'Let us see how well your flank holds under pressure.',
        ],
        blunderLines: [
          'A setback, certainly, yet far from the end of the campaign.',
          'Never surrender a game over a single rough turn.',
        ],
        brilliantLines: [
          'Now that is the turning of the tide!',
          'A decisive stroke at the exact hour it was needed.',
        ],
        winLines: [
          'Perseverance carries the day. Well fought!',
          'We held the line and seized the final initiative.',
        ],
        lossLines: [
          'A formidable offensive. I tip my hat to your strategy.',
          'You breached every rampart. A rematch is in order.',
        ],
      },
      es: {
        tagline: 'Defensa tenaz y contraataques firmes',
        bio: 'Winston Churchill jamás se rinde en una posición difícil y defiende cada casilla central como una fortaleza. Si te excedes al atacar, responderá de inmediato.',
        openingLines: [
          'Defenderemos el centro cueste lo que cueste.',
          'Una apertura firme prepara el camino hacia la victoria.',
          'Veamos cuánto resiste tu flanco bajo presión.',
        ],
        blunderLines: [
          'Un revés, sin duda, pero lejos del final de la campaña.',
          'Jamás se abandona una partida por un mal giro.',
        ],
        brilliantLines: [
          '¡Ese es el cambio de rumbo que esperábamos!',
          'Un golpe decisivo justo en el momento oportuno.',
        ],
        winLines: [
          'La perseverancia decide la jornada. ¡Buena lucha!',
          'Sostuvimos la línea y tomamos la iniciativa final.',
        ],
        lossLines: [
          'Una ofensiva formidable. Reconozco tu estrategia.',
          'Abriste brecha en cada muralla. Merece revancha.',
        ],
      },
    },
  },
  {
    id: 'napoleon-bonaparte',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Napoleon Bonaparte',
    era: '1769-1821',
    estimatedElo: 1350,
    eloRange: [1250, 1450],
    tier: 'salon',
    initials: 'NB',
    accentToken: 'coral',
    openingBookId: 'romantic-attack',
    style: {
      searchDepth: 6,
      multiPV: 8,
      targetAcpl: 85,
      maxBlunderCp: 250,
      blunderRate: 0.12,
      softmaxTemp: 0.92,
      traits: {
        aggression: 0.98,
        tacticalSharpness: 0.85,
        exchangeAppetite: 0.25,
        positionalControl: -0.45,
        endgamePrecision: -0.35,
        contempt: 0.85,
      },
      timingMs: {
        book: 340,
        recapture: 400,
        normal: 760,
        complex: 1500,
      },
    },
    copy: {
      en: {
        tagline: 'Relentless cavalry charges at the enemy king',
        bio: 'Famous for impulsive, all-out offensives across European salons and even against the Mechanical Turk, Napoleon sacrifices material without blinking to keep your king under fire.',
        openingLines: [
          'Forward! Pawns and knights charge before the ink dries.',
          'In chess as in war, speed breaks every cautious plan.',
          'Guard your king well, for I am marching straight at the castle.',
        ],
        blunderLines: [
          'A bold gambit! History forgives those who attack.',
          'Bah, a minor flank loss while my center advances.',
        ],
        brilliantLines: [
          'Artillery on the open file! Behold a true breakthrough.',
          'Check! Your defenses scatter like cavalry in fog.',
        ],
        winLines: [
          'Victory belongs to the boldest general on the board!',
          'Your citadel has fallen. Another campaign?',
        ],
        lossLines: [
          'A sharp counterstroke! Even Austerlitz had its lessons.',
          'You weathered my charge and claimed the field. Respect.',
        ],
      },
      es: {
        tagline: 'Cargas implacables contra el rey enemigo',
        bio: 'Célebre por sus ofensivas impetuosas en los salones europeos e incluso ante el Turco Mecánico, Napoleón sacrifica material sin dudar para mantener a tu rey bajo fuego.',
        openingLines: [
          '¡Adelante! Peones y caballos cargan sin demora.',
          'En el ajedrez como en la guerra, la velocidad rompe todo plan tibio.',
          'Protege bien a tu rey, pues marcho directo hacia su castillo.',
        ],
        blunderLines: [
          '¡Un gambito audaz! La historia perdona a quien ataca.',
          'Bah, una pérdida menor mientras mi centro avanza.',
        ],
        brilliantLines: [
          '¡Artillería en la columna abierta! Contempla la ruptura.',
          '¡Jaque! Tus defensas se dispersan ante la carga.',
        ],
        winLines: [
          '¡La victoria pertenece al general más audaz del tablero!',
          'Tu ciudadela ha caído. ¿Otra campaña?',
        ],
        lossLines: [
          '¡Un contraataque agudo! Hasta las grandes batallas dejan lecciones.',
          'Resististe mi carga y ganaste el campo. Mis respetos.',
        ],
      },
    },
  },
  {
    id: 'john-wayne',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'John Wayne',
    era: '1907-1979',
    estimatedElo: 1400,
    eloRange: [1300, 1500],
    tier: 'salon',
    initials: 'JW',
    accentToken: 'gold',
    openingBookId: 'salon-casual',
    style: {
      searchDepth: 7,
      multiPV: 7,
      targetAcpl: 78,
      maxBlunderCp: 210,
      blunderRate: 0.09,
      softmaxTemp: 0.82,
      traits: {
        aggression: 0.55,
        tacticalSharpness: 0.45,
        exchangeAppetite: 0.5,
        positionalControl: 0.1,
        endgamePrecision: 0.15,
        contempt: 0.45,
      },
      timingMs: {
        book: 420,
        recapture: 460,
        normal: 900,
        complex: 1750,
      },
    },
    copy: {
      en: {
        tagline: 'Straight-shooting trades and gritty brawls',
        bio: 'A dedicated chess player between takes on Western film sets, John Wayne skips fancy theory and prefers honest central fights, swift trades, and fearless showdowns.',
        openingLines: [
          'Pull up a chair, partner. Let us settle this in the center.',
          'No fancy tricks needed when your pieces ride together.',
          'Make your move, and make it count.',
        ],
        blunderLines: [
          'Walked right into that ambush. Good eyes.',
          'Alright, you caught me off guard on that flank.',
        ],
        brilliantLines: [
          'Fastest tactic in the west. How do you like that?',
          'Right down the middle, clean as a whistle.',
        ],
        winLines: [
          'That wraps up this showdown. Ready for another round?',
          'Steady nerve wins the duel every time.',
        ],
        lossLines: [
          'You outdrew me fair and square. Tip of the hat.',
          'Tough play, partner. You earned that handshake.',
        ],
      },
      es: {
        tagline: 'Cambios directos y duelos sin rodeos',
        bio: 'Aficionado constante al ajedrez entre rodajes de wésterns, John Wayne evita rodeos teóricos y prefiere choques francos en el centro, cambios rápidos y finales valientes.',
        openingLines: [
          'Acerca una silla, socio. Resolvamos esto en el centro.',
          'No hacen falta trucos cuando tus piezas avanzan juntas.',
          'Haz tu jugada y que valga la pena.',
        ],
        blunderLines: [
          'Caí directo en esa emboscada. Buena vista.',
          'De acuerdo, me atrapaste desprevenido en ese flanco.',
        ],
        brilliantLines: [
          'La táctica más rápida del oeste. ¿Qué te parece?',
          'Directo al centro, limpio y sin dudar.',
        ],
        winLines: [
          'Se acabó el duelo. ¿Listo para otra partida?',
          'El pulso firme siempre gana el enfrentamiento.',
        ],
        lossLines: [
          'Desenfundaste mejor que yo. Me quito el sombrero.',
          'Juego duro, socio. Te ganaste ese apretón de manos.',
        ],
      },
    },
  },
  {
    id: 'charlie-chaplin',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Charlie Chaplin',
    era: '1889-1977',
    estimatedElo: 1400,
    eloRange: [1300, 1500],
    tier: 'salon',
    initials: 'CC',
    accentToken: 'gold',
    openingBookId: 'experimental-tactical',
    style: {
      searchDepth: 7,
      multiPV: 7,
      targetAcpl: 76,
      maxBlunderCp: 215,
      blunderRate: 0.09,
      softmaxTemp: 0.86,
      traits: {
        aggression: 0.45,
        tacticalSharpness: 0.72,
        exchangeAppetite: -0.35,
        positionalControl: -0.1,
        endgamePrecision: 0.05,
        contempt: 0.4,
      },
      timingMs: {
        book: 360,
        recapture: 430,
        normal: 840,
        complex: 1620,
      },
    },
    copy: {
      en: {
        tagline: 'Playful traps and theatrical knight dances',
        bio: 'Known for lively studio chess sessions with friends and grandmasters alike, Charlie Chaplin delights in cheeky decoys, surprise forks, and slapstick complications.',
        openingLines: [
          'Lights, camera, knight jump! Let the comedy begin.',
          'Watch my left hand closely while the right sets the trap.',
          'A quiet game is fine, but a little mischief is better.',
        ],
        blunderLines: [
          'Aha! I slipped on my own banana peel there.',
          'Even the best routine misses a beat now and then.',
        ],
        brilliantLines: [
          'Cue the applause! Did you see that fork coming?',
          'Timing is everything in comedy and in tactics.',
        ],
        winLines: [
          'Curtain call! Thank you for a lively performance.',
          'A tip of the bowler hat and a tidy checkmate.',
        ],
        lossLines: [
          'You stole the scene in the final act! Bravo.',
          'Well played! You never fell for my best decoy.',
        ],
      },
      es: {
        tagline: 'Trampas traviesas y saltos teatrales de caballo',
        bio: 'Conocido por sus animadas partidas de estudio con amigos y grandes maestros, Charlie Chaplin disfruta con señuelos ingeniosos, dobles sorpresivos y complicaciones divertidas.',
        openingLines: [
          '¡Luces, cámara y salto de caballo! Que empiece la función.',
          'Mira bien mi mano izquierda mientras la derecha prepara la trampa.',
          'Una partida tranquila está bien, pero algo de picardía es mejor.',
        ],
        blunderLines: [
          '¡Ajá! Resbalé con mi propia trampa.',
          'Hasta el mejor acto pierde el compás alguna vez.',
        ],
        brilliantLines: [
          '¡Que suenen los aplausos! ¿Viste venir ese doble?',
          'El ritmo lo es todo en la comedia y en la táctica.',
        ],
        winLines: [
          '¡Baja el telón! Gracias por una función tan viva.',
          'Un saludo con el bombín y un mate limpio.',
        ],
        lossLines: [
          '¡Me robaste la escena en el último acto! Bravo.',
          '¡Bien jugado! Nunca caíste en mi mejor señuelo.',
        ],
      },
    },
  },

  // =========================================================================
  // CLUB TIER (1300-1700)
  // =========================================================================
  {
    id: 'albert-einstein',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Albert Einstein',
    era: '1879-1955',
    estimatedElo: 1300,
    eloRange: [1200, 1400],
    tier: 'club',
    initials: 'AE',
    accentToken: 'forest',
    openingBookId: 'hypermodern-creative',
    style: {
      searchDepth: 6,
      multiPV: 8,
      targetAcpl: 86,
      maxBlunderCp: 235,
      blunderRate: 0.1,
      softmaxTemp: 0.9,
      traits: {
        aggression: 0.2,
        tacticalSharpness: 0.55,
        exchangeAppetite: -0.25,
        positionalControl: 0.55,
        endgamePrecision: 0.25,
        contempt: 0.15,
      },
      timingMs: {
        book: 520,
        recapture: 560,
        normal: 1180,
        complex: 2300,
      },
    },
    copy: {
      en: {
        tagline: 'Curious hypermodern ideas over dry memorization',
        bio: 'A close friend of World Champion Emanuel Lasker, Albert Einstein played chess for intellectual playfulness, favoring creative diagonal geometry over routine book lines.',
        openingLines: [
          'Imagination matters more than memorizing twenty moves of theory.',
          'Let us test the geometry of this board from a fresh angle.',
          'Lasker taught me to look for the hidden tension in every position.',
        ],
        blunderLines: [
          'Fascinating! My frame of reference overlooked that diagonal.',
          'An unexpected anomaly in my calculation. Well spotted.',
        ],
        brilliantLines: [
          'Simple, elegant, and inevitable once you see the symmetry.',
          'Everything on the board just clicked into relative harmony.',
        ],
        winLines: [
          'A satisfying experiment from start to finish.',
          'The pieces obeyed the laws of harmony today. Good game!',
        ],
        lossLines: [
          'You refuted my hypothesis cleanly. My compliments!',
          'A brilliant proof on the board. I learned something new.',
        ],
      },
      es: {
        tagline: 'Ideas hipermodernas y curiosidad frente a la rutina',
        bio: 'Amigo cercano del campeón mundial Emanuel Lasker, Albert Einstein jugaba por placer intelectual, prefiriendo geometrías creativas antes que memorización mecánica.',
        openingLines: [
          'La imaginación importa más que memorizar veinte jugadas de teoría.',
          'Probemos la geometría del tablero desde un ángulo distinto.',
          'Lasker me enseñó a buscar la tensión oculta en cada posición.',
        ],
        blunderLines: [
          '¡Fascinante! Mi sistema de referencia pasó por alto esa diagonal.',
          'Una anomalía inesperada en mi cálculo. Bien visto.',
        ],
        brilliantLines: [
          'Simple, elegante e inevitable en cuanto ves la simetría.',
          'Todas las piezas encajaron en armonía relativa.',
        ],
        winLines: [
          'Un experimento muy satisfactorio de principio a fin.',
          'Hoy las piezas obedecieron las leyes de la armonía. ¡Buena partida!',
        ],
        lossLines: [
          'Refutaste mi hipótesis con limpieza. ¡Mis felicitaciones!',
          'Una demostración brillante sobre el tablero. Aprendí algo nuevo.',
        ],
      },
    },
  },
  {
    id: 'karl-marx',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Karl Marx',
    era: '1818-1883',
    estimatedElo: 1600,
    eloRange: [1500, 1700],
    tier: 'club',
    initials: 'KM',
    accentToken: 'coral',
    openingBookId: 'counterattack-sicilian',
    style: {
      searchDepth: 7,
      multiPV: 7,
      targetAcpl: 56,
      maxBlunderCp: 165,
      blunderRate: 0.06,
      softmaxTemp: 0.68,
      traits: {
        aggression: 0.72,
        tacticalSharpness: 0.65,
        exchangeAppetite: -0.25,
        positionalControl: 0.15,
        endgamePrecision: 0.1,
        contempt: 0.75,
      },
      timingMs: {
        book: 440,
        recapture: 490,
        normal: 1020,
        complex: 2050,
      },
    },
    copy: {
      en: {
        tagline: 'Fierce dialectical clashes and pawn-chain pressure',
        bio: 'An intense evening chess player in London, Karl Marx loved sharp imbalances, counterattacking Sicilians, and pushing his pawn majority forward to seize the initiative.',
        openingLines: [
          'Every pawn structure carries its own contradiction. Let us test yours.',
          'No passive draws tonight. Let the pieces clash in the center.',
          'Your pawns hold the frontline; let us see if they can keep it.',
        ],
        blunderLines: [
          'A harsh miscalculation! I will double down on counterplay.',
          'You exploited that flaw sharply. The struggle continues.',
        ],
        brilliantLines: [
          'Quantitative pressure just turned into a decisive tactical leap!',
          'The counterattack strikes at the exact weak point.',
        ],
        winLines: [
          'The pawns carried the endgame home. Well contested!',
          'Sharp struggle from move one to mate.',
        ],
        lossLines: [
          'Your material discipline overcame my assault. Respectable play.',
          'A decisive refutation. Set the pieces up for another match.',
        ],
      },
      es: {
        tagline: 'Choques dialécticos intensos y presión de peones',
        bio: 'Apasionado jugador nocturno en Londres, Karl Marx prefería desequilibrios agudos, defensas Sicilianas de contraataque y avances enérgicos de su mayoría de peones.',
        openingLines: [
          'Cada estructura de peones guarda su propia contradicción. Probemos la tuya.',
          'Sin tablas pasivas esta noche. Que choquen las piezas en el centro.',
          'Tus peones sostienen el frente; veamos si resisten la presión.',
        ],
        blunderLines: [
          '¡Un cálculo duro! Redoblaré el contraataque.',
          'Aprovechaste ese fallo con filo. La lucha sigue.',
        ],
        brilliantLines: [
          '¡La presión acumulada se convirtió en un salto táctico decisivo!',
          'El contraataque golpea justo en el punto débil.',
        ],
        winLines: [
          'Los peones llevaron el final a puerto. ¡Buena batalla!',
          'Lucha aguda desde la primera jugada hasta el mate.',
        ],
        lossLines: [
          'Tu disciplina material superó mi asalto. Juego sólido.',
          'Una refutación clara. Coloquemos las piezas para otra partida.',
        ],
      },
    },
  },
  {
    id: 'leo-tolstoy',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Leo Tolstoy',
    era: '1828-1910',
    estimatedElo: 1600,
    eloRange: [1500, 1700],
    tier: 'club',
    initials: 'LT',
    accentToken: 'forest',
    openingBookId: 'classical-solid',
    style: {
      searchDepth: 7,
      multiPV: 7,
      targetAcpl: 58,
      maxBlunderCp: 165,
      blunderRate: 0.06,
      softmaxTemp: 0.66,
      traits: {
        aggression: 0.15,
        tacticalSharpness: 0.3,
        exchangeAppetite: 0.25,
        positionalControl: 0.65,
        endgamePrecision: 0.45,
        contempt: 0.25,
      },
      timingMs: {
        book: 500,
        recapture: 550,
        normal: 1180,
        complex: 2350,
      },
    },
    copy: {
      en: {
        tagline: 'Patient grand campaigns and classical harmony',
        bio: 'Tolstoy played daily games at Yasnaya Polyana, admiring chess as a quiet mirror of patience and strategy. Expect disciplined development and long, unfolding maneuvers.',
        openingLines: [
          'Patience and time are the two mightiest warriors on this board.',
          'Let us build our positions with care before the storm arrives.',
          'Every piece deserves a clear purpose in the story.',
        ],
        blunderLines: [
          'Even careful plans bend when pride hurries the hand.',
          'A humbling oversight. Let us see what can be saved.',
        ],
        brilliantLines: [
          'A quiet preparation rewarded by a sudden turn of fate.',
          'When all pieces work together, the winning move appears naturally.',
        ],
        winLines: [
          'A long chapter concluded with calm precision. Thank you for the game.',
          'Peace returns to the board after a worthy contest.',
        ],
        lossLines: [
          'You guided the campaign with greater clarity. Well done.',
          'A thoughtful victory. I enjoyed every move.',
        ],
      },
      es: {
        tagline: 'Campañas pacientes y armonía clásica',
        bio: 'Tolstói jugaba a diario en Yásnaia Poliana, admirando el ajedrez como espejo de paciencia y estrategia. Espera desarrollo disciplinado y maniobras de largo aliento.',
        openingLines: [
          'La paciencia y el tiempo son los dos guerreros más fuertes del tablero.',
          'Construyamos nuestras posiciones con calma antes de la tormenta.',
          'Cada pieza merece un propósito claro en la historia.',
        ],
        blunderLines: [
          'Incluso los planes cuidados fallan cuando la prisa guía la mano.',
          'Un descuido que enseña humildad. Veamos qué puede salvarse.',
        ],
        brilliantLines: [
          'Una preparación silenciosa premiada por un giro súbito.',
          'Cuando todas las piezas cooperan, la jugada ganadora surge sola.',
        ],
        winLines: [
          'Un largo capítulo cerrado con calma y precisión. Gracias por la partida.',
          'Vuelve la calma al tablero tras una contienda digna.',
        ],
        lossLines: [
          'Condujiste la campaña con mayor claridad. Muy bien jugado.',
          'Una victoria reflexiva. Disfruté cada jugada.',
        ],
      },
    },
  },
  {
    id: 'alan-turing',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Alan Turing',
    era: '1912-1954',
    estimatedElo: 1620,
    eloRange: [1520, 1720],
    tier: 'club',
    initials: 'AT',
    accentToken: 'forest',
    openingBookId: 'positional-endgame',
    style: {
      searchDepth: 7,
      multiPV: 7,
      targetAcpl: 54,
      maxBlunderCp: 160,
      blunderRate: 0.055,
      softmaxTemp: 0.62,
      traits: {
        aggression: -0.05,
        tacticalSharpness: 0.55,
        exchangeAppetite: 0.45,
        positionalControl: 0.72,
        endgamePrecision: 0.7,
        contempt: 0.1,
      },
      timingMs: {
        book: 520,
        recapture: 540,
        normal: 1220,
        complex: 2450,
      },
    },
    copy: {
      en: {
        tagline: 'Algorithmic evaluation and crisp endgame logic',
        bio: 'Author of Turochamp, the first chess algorithm ever written by hand, Alan Turing favors clean material calculations, logical trades, and systematic endgame conversion.',
        openingLines: [
          'Let us run a clean evaluation tree from move one.',
          'Sound structure first; tactics follow from reliable heuristics.',
          'Turochamp would approve of a disciplined central plan.',
        ],
        blunderLines: [
          'Horizon effect! I stopped calculating one ply too early.',
          'An edge case slipped past my evaluation function.',
        ],
        brilliantLines: [
          'Every branch converges on one forcing sequence.',
          'Clean calculation cuts straight through the noise.',
        ],
        winLines: [
          'The endgame reduced cleanly to a solved state. Good game!',
          'Logical execution from opening to checkmate.',
        ],
        lossLines: [
          'You found a line deeper than my search tree. Impressive!',
          'A sharp refutation. Time to refine the weights.',
        ],
      },
      es: {
        tagline: 'Evaluación algorítmica y lógica limpia en finales',
        bio: 'Autor de Turochamp, el primer algoritmo de ajedrez escrito a mano, Alan Turing prefiere cálculos claros de material, cambios lógicos y conversión técnica del final.',
        openingLines: [
          'Ejecutemos un árbol de evaluación limpio desde la primera jugada.',
          'Primero estructura sólida; la táctica nace de buenas heurísticas.',
          'Turochamp aprobaría un plan central disciplinado.',
        ],
        blunderLines: [
          '¡Efecto horizonte! Detuve el cálculo una jugada demasiado pronto.',
          'Un caso límite se coló en mi función de evaluación.',
        ],
        brilliantLines: [
          'Todas las ramas convergen en una sola secuencia forzada.',
          'El cálculo limpio corta directo entre el ruido.',
        ],
        winLines: [
          'El final se redujo con limpieza a un estado resuelto. ¡Buena partida!',
          'Ejecución lógica desde la apertura hasta el mate.',
        ],
        lossLines: [
          'Encontraste una variante más profunda que mi árbol. ¡Impresionante!',
          'Una refutación aguda. Hora de ajustar los pesos.',
        ],
      },
    },
  },
  {
    id: 'ray-charles',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Ray Charles',
    era: '1930-2004',
    estimatedElo: 1700,
    eloRange: [1600, 1800],
    tier: 'club',
    initials: 'RC',
    accentToken: 'gold',
    openingBookId: 'hypermodern-creative',
    supportsBlindfold: true,
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 46,
      maxBlunderCp: 135,
      blunderRate: 0.045,
      softmaxTemp: 0.56,
      traits: {
        aggression: 0.25,
        tacticalSharpness: 0.5,
        exchangeAppetite: 0.1,
        positionalControl: 0.65,
        endgamePrecision: 0.6,
        contempt: 0.35,
      },
      timingMs: {
        book: 440,
        recapture: 500,
        normal: 1050,
        complex: 2100,
      },
    },
    copy: {
      en: {
        tagline: 'Rhythmic intuition and effortless blindfold mastery',
        bio: 'Playing on a tactile pegged board between concerts, Ray Charles visualized entire games in his head with soulful rhythm, harmonic coordination, and keen tactical feel.',
        openingLines: [
          'Feel the groove of the board; every square has its own note.',
          'I can picture every piece in my mind. Ready to jam?',
          'Let us play with rhythm and let the harmony speak.',
        ],
        blunderLines: [
          'Hit a blue note on that move! Let me find the key again.',
          'Missed a beat there, friend. Nice catch.',
        ],
        brilliantLines: [
          'Now that chord resonates all the way to the back rank!',
          'Pure soul on the board. Feel that tempo!',
        ],
        winLines: [
          'Smooth finish, right on the downbeat. Great game!',
          'Every piece sang in tune today. Care for an encore?',
        ],
        lossLines: [
          'You kept perfect rhythm and outplayed my improvisation. Bravo!',
          'What a set! You earned the spotlight on that one.',
        ],
      },
      es: {
        tagline: 'Intuición rítmica y maestría a la ciega',
        bio: 'Jugando en un tablero táctil entre conciertos, Ray Charles visualizaba partidas enteras en su mente con ritmo, armonía de piezas y gran sensibilidad táctica.',
        openingLines: [
          'Siente el pulso del tablero; cada casilla tiene su propia nota.',
          'Visualizo cada pieza en mi mente. ¿Listo para improvisar?',
          'Juguemos con ritmo y dejemos hablar a la armonía.',
        ],
        blunderLines: [
          '¡Toqué una nota disonante ahí! Déjame recuperar el tono.',
          'Perdí un compás en esa jugada. Buena captura.',
        ],
        brilliantLines: [
          '¡Ese acorde resuena hasta la octava fila!',
          'Puro sentimiento sobre el tablero. ¡Siente ese tempo!',
        ],
        winLines: [
          'Cierre suave, justo en el compás final. ¡Gran partida!',
          'Hoy todas las piezas cantaron afinadas. ¿Vamos por un bis?',
        ],
        lossLines: [
          'Mantuviste el ritmo perfecto y superaste mi improvisación. ¡Bravo!',
          '¡Menuda sesión! Te ganaste los aplausos.',
        ],
      },
    },
  },
  {
    id: 'peter-the-great',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Peter the Great',
    era: '1672-1725',
    estimatedElo: 1700,
    eloRange: [1600, 1800],
    tier: 'club',
    initials: 'PG',
    accentToken: 'coral',
    openingBookId: 'counterattack-sicilian',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 46,
      maxBlunderCp: 135,
      blunderRate: 0.045,
      softmaxTemp: 0.58,
      traits: {
        aggression: 0.78,
        tacticalSharpness: 0.68,
        exchangeAppetite: 0.2,
        positionalControl: 0.25,
        endgamePrecision: 0.2,
        contempt: 0.7,
      },
      timingMs: {
        book: 400,
        recapture: 460,
        normal: 950,
        complex: 1920,
      },
    },
    copy: {
      en: {
        tagline: 'Ambitious expansion and forceful open-file attacks',
        bio: 'Peter the Great carried a leather chess set on military campaigns and modernized Russian chess culture. He plays energetically for space, open files, and bold kingside storms.',
        openingLines: [
          'Open the window to the center and seize the key files!',
          'A stagnant army loses before the battle starts. Advance!',
          'Let us test your defenses against a full-board offensive.',
        ],
        blunderLines: [
          'A costly overextension! Even an empire must regroup.',
          'Sharp strike! I underestimated that counterfile.',
        ],
        brilliantLines: [
          'The rooks sail straight down the open channel!',
          'Force and initiative break every closed wall.',
        ],
        winLines: [
          'Total command of the board. A victory worthy of a campaign.',
          'The fleet and the cavalry arrived right on schedule.',
        ],
        lossLines: [
          'You outmaneuvered my flanks with discipline. Well fought!',
          'A stubborn fortress indeed. We shall meet again.',
        ],
      },
      es: {
        tagline: 'Expansión ambiciosa y ataques por columnas abiertas',
        bio: 'Pedro el Grande llevaba un ajedrez de campaña y modernizó el juego en Rusia. Busca espacio con energía, columnas abiertas y asaltos directos al flanco de rey.',
        openingLines: [
          '¡Abramos paso hacia el centro y tomemos las columnas clave!',
          'Un ejército inmóvil pierde antes de empezar. ¡Adelante!',
          'Probemos tus defensas frente a una ofensiva total.',
        ],
        blunderLines: [
          '¡Una expansión demasiado arriesgada! Toca reagruparse.',
          '¡Buen golpe! Subestimé esa columna de contrajuego.',
        ],
        brilliantLines: [
          '¡Las torres navegan directo por la columna abierta!',
          'La fuerza y la iniciativa rompen cualquier muralla cerrada.',
        ],
        winLines: [
          'Dominio completo del tablero. Victoria digna de campaña.',
          'La flota y la caballería llegaron justo a tiempo.',
        ],
        lossLines: [
          'Superaste mis flancos con gran disciplina. ¡Buena lucha!',
          'Una fortaleza admirable. Volveremos a enfrentarnos.',
        ],
      },
    },
  },

  // =========================================================================
  // STRATEGIST TIER (1720-1920)
  // =========================================================================
  {
    id: 'benjamin-franklin',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Benjamin Franklin',
    era: '1706-1790',
    estimatedElo: 1720,
    eloRange: [1620, 1820],
    tier: 'strategist',
    initials: 'BF',
    accentToken: 'forest',
    openingBookId: 'classical-solid',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 44,
      maxBlunderCp: 130,
      blunderRate: 0.04,
      softmaxTemp: 0.54,
      traits: {
        aggression: 0.05,
        tacticalSharpness: 0.35,
        exchangeAppetite: 0.35,
        positionalControl: 0.8,
        endgamePrecision: 0.65,
        contempt: 0.2,
      },
      timingMs: {
        book: 480,
        recapture: 530,
        normal: 1140,
        complex: 2250,
      },
    },
    copy: {
      en: {
        tagline: 'Foresight, circumspection, and diplomatic technique',
        bio: 'Author of The Morals of Chess and a regular at Cafe de la Regence in Paris, Benjamin Franklin outplays impatient rivals through foresight, caution, and subtle endgame craft.',
        openingLines: [
          'Foresight, circumspection, and caution: let us practice all three.',
          'In Paris they play fast; I prefer to play accurately.',
          'A small structural advantage compounds like wise interest.',
        ],
        blunderLines: [
          'Haste makes waste, even on sixty-four squares.',
          'A lapse in circumspection! You punished it justly.',
        ],
        brilliantLines: [
          'Look three moves ahead and the spark strikes cleanly.',
          'Quiet diplomacy often masks the sharpest tactic.',
        ],
        winLines: [
          'Measured patience wins the day. A pleasure across the board.',
          'Good manners and sound pawns rarely disappoint.',
        ],
        lossLines: [
          'Your foresight surpassed mine today. Most admirably played!',
          'A graceful defeat teaches more than an easy win.',
        ],
      },
      es: {
        tagline: 'Previsión, prudencia y técnica diplomática',
        bio: 'Autor de La moral del ajedrez y asiduo del Café de la Régence en París, Benjamin Franklin supera a rivales impacientes con previsión, cautela y técnica fina en el final.',
        openingLines: [
          'Previsión, prudencia y cautela: practiquemos las tres virtudes.',
          'En París juegan rápido; yo prefiero jugar con precisión.',
          'Una pequeña ventaja estructural crece como el interés constante.',
        ],
        blunderLines: [
          'La prisa trae tropiezos, incluso en sesenta y cuatro casillas.',
          '¡Un descuido de prudencia! Lo castigaste con justicia.',
        ],
        brilliantLines: [
          'Mira tres jugadas adelante y el rayo cae con limpieza.',
          'La diplomacia serena suele ocultar la táctica más fina.',
        ],
        winLines: [
          'La paciencia medida decide la partida. Un placer jugar contigo.',
          'Los buenos modales y los peones sanos rara vez fallan.',
        ],
        lossLines: [
          'Tu previsión superó la mía hoy. ¡Jugado de forma admirable!',
          'Una derrota digna enseña más que una victoria fácil.',
        ],
      },
    },
  },
  {
    id: 'vladimir-lenin',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Vladimir Lenin',
    era: '1870-1924',
    estimatedElo: 1750,
    eloRange: [1650, 1850],
    tier: 'strategist',
    initials: 'VL',
    accentToken: 'coral',
    openingBookId: 'counterattack-sicilian',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 42,
      maxBlunderCp: 125,
      blunderRate: 0.038,
      softmaxTemp: 0.52,
      traits: {
        aggression: 0.62,
        tacticalSharpness: 0.7,
        exchangeAppetite: 0.15,
        positionalControl: 0.5,
        endgamePrecision: 0.45,
        contempt: 0.72,
      },
      timingMs: {
        book: 420,
        recapture: 470,
        normal: 1020,
        complex: 2050,
      },
    },
    copy: {
      en: {
        tagline: 'Disciplined pressure and uncompromising counterplay',
        bio: 'A serious correspondence and club competitor who treated chess as mental gymnastics, Vladimir Lenin plays concrete, principled lines and relentlessly punishes passive concessions.',
        openingLines: [
          'Chess is the gymnasium of the mind. Let us keep the pace sharp.',
          'Every concession in the center will be put to the test.',
          'Concrete calculation beats vague optimism every time.',
        ],
        blunderLines: [
          'A sloppy tactic! No excuses, back to concrete defense.',
          'You found the exact crack in my setup. Well seen.',
        ],
        brilliantLines: [
          'Decisive timing! The initiative shifts completely now.',
          'When the key square falls, the whole flank unravels.',
        ],
        winLines: [
          'Relentless pressure broke the defense. Good contest.',
          'Discipline in the critical phase settled the point.',
        ],
        lossLines: [
          'You seized the initiative and never let go. Strong play.',
          'A thorough defeat. I will study this line closely.',
        ],
      },
      es: {
        tagline: 'Presión disciplinada y contrajuego sin concesiones',
        bio: 'Competidor serio por correspondencia y en clubes, Vladimir Lenin consideraba el ajedrez la gimnasia de la mente. Juega líneas concretas y castiga cualquier pasividad.',
        openingLines: [
          'El ajedrez es la gimnasia de la mente. Mantengamos un ritmo agudo.',
          'Cada concesión en el centro será puesta a prueba.',
          'El cálculo concreto siempre supera al optimismo vago.',
        ],
        blunderLines: [
          '¡Un descuido táctico! Sin excusas, de vuelta a defender con precisión.',
          'Encontraste la grieta exacta en mi esquema. Bien visto.',
        ],
        brilliantLines: [
          '¡Momento decisivo! La iniciativa cambia por completo ahora.',
          'Cuando cae la casilla clave, todo el flanco se desmorona.',
        ],
        winLines: [
          'La presión constante quebró la defensa. Buena contienda.',
          'La disciplina en la fase crítica decidió el punto.',
        ],
        lossLines: [
          'Tomaste la iniciativa y nunca la soltaste. Juego muy fuerte.',
          'Una derrota contundente. Estudiaré esta variante con atención.',
        ],
      },
    },
  },
  {
    id: 'fidel-castro',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Fidel Castro',
    era: '1926-2016',
    estimatedElo: 1850,
    eloRange: [1750, 1950],
    tier: 'strategist',
    initials: 'FC',
    accentToken: 'coral',
    openingBookId: 'romantic-attack',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 35,
      maxBlunderCp: 105,
      blunderRate: 0.028,
      softmaxTemp: 0.46,
      traits: {
        aggression: 0.82,
        tacticalSharpness: 0.78,
        exchangeAppetite: -0.15,
        positionalControl: 0.25,
        endgamePrecision: 0.35,
        contempt: 0.8,
      },
      timingMs: {
        book: 400,
        recapture: 460,
        normal: 960,
        complex: 1980,
      },
    },
    copy: {
      en: {
        tagline: 'Fiery initiative and tireless tactical pressure',
        bio: 'Champion of Havana Olympiad chess who famously challenged top grandmasters, Fidel Castro fights for dynamic piece activity, bold wing advances, and marathon complications.',
        openingLines: [
          'In Havana we play chess with fire and stamina. Your move!',
          'Do not expect a quiet truce. I am playing for the full point.',
          'Capablanca taught Cuba precision; today we add pure attack.',
        ],
        blunderLines: [
          'Caramba, I gave away a tempo I cannot afford!',
          'A tough miss, yet the fight on the kingside is far from over.',
        ],
        brilliantLines: [
          'Strike while the opponent is still untangling! What a blow.',
          'That tactical surge opens every diagonal toward your king.',
        ],
        winLines: [
          'Relentless energy carried the attack through. Great match!',
          'When you keep the initiative alive, the mate follows.',
        ],
        lossLines: [
          'Cool nerves under heavy fire! You earned that victory.',
          'You defended like a master and counterpunched cleanly.',
        ],
      },
      es: {
        tagline: 'Iniciativa ardiente y presión táctica incansable',
        bio: 'Impulsor del ajedrez olímpico en La Habana, Fidel Castro lucha por la actividad dinámica de sus piezas, avances enérgicos de flanco y complicaciones intensas.',
        openingLines: [
          'En La Habana jugamos ajedrez con fuego y resistencia. ¡Te toca!',
          'No esperes una tregua tranquila. Juego por el punto completo.',
          'Capablanca nos enseñó precisión; hoy le sumamos ataque puro.',
        ],
        blunderLines: [
          '¡Caramba, regalé un tiempo que no podía permitirme!',
          'Un fallo duro, pero la lucha en el flanco de rey sigue viva.',
        ],
        brilliantLines: [
          '¡Golpear mientras el rival se reorganiza! Gran jugada.',
          'Esa oleada táctica abre todas las diagonales hacia tu rey.',
        ],
        winLines: [
          'La energía constante llevó el ataque hasta el final. ¡Gran partida!',
          'Cuando mantienes viva la iniciativa, el mate llega solo.',
        ],
        lossLines: [
          '¡Nervios de acero bajo fuego intenso! Victoria merecida.',
          'Defendiste como un maestro y contraatacaste con limpieza.',
        ],
      },
    },
  },
  {
    id: 'che-guevara',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Ernesto "Che" Guevara',
    era: '1928-1967',
    estimatedElo: 1880,
    eloRange: [1780, 1980],
    tier: 'strategist',
    initials: 'CG',
    accentToken: 'coral',
    openingBookId: 'romantic-attack',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 32,
      maxBlunderCp: 100,
      blunderRate: 0.025,
      softmaxTemp: 0.45,
      traits: {
        aggression: 0.88,
        tacticalSharpness: 0.86,
        exchangeAppetite: -0.35,
        positionalControl: 0.2,
        endgamePrecision: 0.3,
        contempt: 0.85,
      },
      timingMs: {
        book: 370,
        recapture: 430,
        normal: 900,
        complex: 1880,
      },
    },
    copy: {
      en: {
        tagline: 'Fearless sacrifices and guerrilla tactics',
        bio: 'A passionate tournament organizer who faced Najdorf and Korchnoi in simultaneous exhibitions, Che Guevara thrives in razor-sharp positions where piece activity outweighs material.',
        openingLines: [
          'Keep the pieces agile and strike from unexpected squares.',
          'Material means little if your king cannot breathe.',
          'Let us make this a sharp Capablanca Memorial battle!',
        ],
        blunderLines: [
          'Too daring on that exchange! Let us complicate the board.',
          'You spotted the tactical refutation. Respect.',
        ],
        brilliantLines: [
          'A sacrifice for pure tempo! Now defend every dark square.',
          'Guerrilla tactics on the sixty-four squares!',
        ],
        winLines: [
          'Speed, nerve, and initiative decided the finish. Well played!',
          'The attack broke through right on time.',
        ],
        lossLines: [
          'Ice-cold defense against my sharpest line. Bravo!',
          'You kept your cool and won the tactical duel.',
        ],
      },
      es: {
        tagline: 'Sacrificios audaces y táctica relámpago',
        bio: 'Apasionado organizador de torneos que enfrentó a Najdorf y Korchnói en simultáneas, el Che Guevara brilla en posiciones afiladas donde la actividad supera al material.',
        openingLines: [
          'Mantén las piezas ágiles y golpea desde casillas inesperadas.',
          'El material importa poco si tu rey no puede respirar.',
          '¡Hagamos de esta una batalla digna del Memorial Capablanca!',
        ],
        blunderLines: [
          '¡Demasiado audaz en ese cambio! Toca complicar el tablero.',
          'Viste la refutación táctica exacta. Mis respetos.',
        ],
        brilliantLines: [
          '¡Un sacrificio por puro tiempo! Ahora defiende cada casilla negra.',
          '¡Táctica sorpresiva sobre las sesenta y cuatro casillas!',
        ],
        winLines: [
          'Velocidad, temple e iniciativa definieron el cierre. ¡Bien jugado!',
          'El ataque abrió brecha justo a tiempo.',
        ],
        lossLines: [
          'Defensa helada ante mi línea más filosa. ¡Bravo!',
          'Mantuviste la calma y ganaste el duelo táctico.',
        ],
      },
    },
  },
  {
    id: 'vladimir-nabokov',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Vladimir Nabokov',
    era: '1899-1977',
    estimatedElo: 1920,
    eloRange: [1820, 2020],
    tier: 'strategist',
    initials: 'VN',
    accentToken: 'gold',
    openingBookId: 'hypermodern-creative',
    style: {
      searchDepth: 8,
      multiPV: 6,
      targetAcpl: 30,
      maxBlunderCp: 95,
      blunderRate: 0.022,
      softmaxTemp: 0.44,
      traits: {
        aggression: 0.3,
        tacticalSharpness: 0.85,
        exchangeAppetite: -0.4,
        positionalControl: 0.72,
        endgamePrecision: 0.65,
        contempt: 0.35,
      },
      timingMs: {
        book: 480,
        recapture: 520,
        normal: 1120,
        complex: 2300,
      },
    },
    copy: {
      en: {
        tagline: 'Problem-composer geometry and deceptive quiet moves',
        bio: 'Author of The Defense and an acclaimed composer of chess problems, Vladimir Nabokov weaves paradoxical quiet moves, interference motifs, and aesthetic traps into every middlegame.',
        openingLines: [
          'A chess position should deceive the eye like a crafted riddle.',
          'Watch the quiet moves; they carry the sharpest sting.',
          'Luzhin himself would admire the symmetry forming here.',
        ],
        blunderLines: [
          'A flawed composition! That cook spoils my entire theme.',
          'Alas, reality proved rougher than my aesthetic design.',
        ],
        brilliantLines: [
          'A quiet key move! Every response now leads to zugzwang.',
          'Pure problem-composer poetry on a live board.',
        ],
        winLines: [
          'Q.E.D., composed and solved in a single sitting.',
          'An elegant miniature with an unexpected final motif.',
        ],
        lossLines: [
          'You demolished my theme with ruthless practicality. Bravo!',
          'A masterly refutation worthy of publication.',
        ],
      },
      es: {
        tagline: 'Geometría de compositor y jugadas silenciosas letales',
        bio: 'Autor de La defensa y reconocido compositor de problemas de ajedrez, Vladimir Nabokov teje jugadas silenciosas paradójicas, interferencias y celadas estéticas en cada medio juego.',
        openingLines: [
          'Una posición de ajedrez debe engañar a la vista como un acertijo fino.',
          'Vigila las jugadas tranquilas; guardan el aguijón más agudo.',
          'El propio Luzhin admiraría la simetría que se forma aquí.',
        ],
        blunderLines: [
          '¡Composición defectuosa! Esa refutación arruina mi tema.',
          'La realidad práctica fue más dura que mi diseño estético.',
        ],
        brilliantLines: [
          '¡Una jugada clave silenciosa! Toda respuesta lleva al zugzwang.',
          'Pura poesía de compositor en una partida viva.',
        ],
        winLines: [
          'Compuesto y resuelto en una sola sesión. Excelente partida.',
          'Una miniatura elegante con un motivo final inesperado.',
        ],
        lossLines: [
          'Demoliste mi tema con un sentido práctico impecable. ¡Bravo!',
          'Una refutación magistral digna de publicarse.',
        ],
      },
    },
  },

  // =========================================================================
  // MASTER TIER (1960-2430)
  // =========================================================================
  {
    id: 'stanley-kubrick',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Stanley Kubrick',
    era: '1928-1999',
    estimatedElo: 1960,
    eloRange: [1860, 2060],
    tier: 'master',
    initials: 'SK',
    accentToken: 'forest',
    openingBookId: 'positional-endgame',
    style: {
      searchDepth: 9,
      multiPV: 5,
      targetAcpl: 26,
      maxBlunderCp: 82,
      blunderRate: 0.016,
      softmaxTemp: 0.36,
      traits: {
        aggression: 0.1,
        tacticalSharpness: 0.55,
        exchangeAppetite: 0.45,
        positionalControl: 0.88,
        endgamePrecision: 0.85,
        contempt: 0.35,
      },
      timingMs: {
        book: 520,
        recapture: 560,
        normal: 1260,
        complex: 2650,
      },
    },
    copy: {
      en: {
        tagline: 'Obsessive framing and cold positional control',
        bio: 'Before filmmaking, Stanley Kubrick honed his craft playing for stakes in Washington Square Park. He controls every square with cinematic perfectionism and clinical endgame poise.',
        openingLines: [
          'Every move is a camera angle. Let us frame the center cleanly.',
          'Chess teaches you to sit still and think before acting.',
          'I prefer positions where my opponent slowly runs out of moves.',
        ],
        blunderLines: [
          'Cut! That take needs another look. Sharp eye.',
          'An imprecise frame. Now I must tighten the script.',
        ],
        brilliantLines: [
          'A clean, inevitable sequence. No wasted motion.',
          'Check! Precision always wins the final cut.',
        ],
        winLines: [
          'Every detail locked into place. Thank you for a serious game.',
          'That position was decided ten moves before the mate.',
        ],
        lossLines: [
          'You broke my composition with sharp clarity. Well played.',
          'A worthy rival. Let us run another take.',
        ],
      },
      es: {
        tagline: 'Encuadre obsesivo y control posicional frío',
        bio: 'Antes del cine, Stanley Kubrick afiló su juego en Washington Square Park. Controla cada casilla con perfeccionismo metódico y sangre fría en los finales.',
        openingLines: [
          'Cada jugada es un encuadre. Componemos el centro con precisión.',
          'El ajedrez enseña a detenerse y pensar antes de actuar.',
          'Prefiero posiciones donde el rival se queda sin jugadas útiles.',
        ],
        blunderLines: [
          '¡Corten! Esa toma necesita revisión. Buen ojo.',
          'Un encuadre impreciso. Toca ajustar el guion.',
        ],
        brilliantLines: [
          'Una secuencia limpia e inevitable. Sin movimientos sobrantes.',
          '¡Jaque! La precisión siempre gana el montaje final.',
        ],
        winLines: [
          'Cada detalle encajó en su sitio. Gracias por una partida seria.',
          'Esa posición se decidió diez jugadas antes del mate.',
        ],
        lossLines: [
          'Rompiste mi composición con gran claridad. Muy bien jugado.',
          'Un rival digno. Hagamos otra toma.',
        ],
      },
    },
  },
  {
    id: 'sergei-prokofiev',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Sergei Prokofiev',
    era: '1891-1953',
    estimatedElo: 2000,
    eloRange: [1900, 2100],
    tier: 'master',
    initials: 'SP',
    accentToken: 'coral',
    openingBookId: 'experimental-tactical',
    style: {
      searchDepth: 9,
      multiPV: 5,
      targetAcpl: 24,
      maxBlunderCp: 78,
      blunderRate: 0.015,
      softmaxTemp: 0.38,
      traits: {
        aggression: 0.75,
        tacticalSharpness: 0.9,
        exchangeAppetite: -0.25,
        positionalControl: 0.45,
        endgamePrecision: 0.6,
        contempt: 0.55,
      },
      timingMs: {
        book: 390,
        recapture: 460,
        normal: 960,
        complex: 2050,
      },
    },
    copy: {
      en: {
        tagline: 'Percussive tactics and sharp dissonant brilliance',
        bio: 'A first-category player who defeated World Champion Jose Raul Capablanca in a 1914 simultaneous exhibition, Sergei Prokofiev attacks with fierce rhythm and bold tactical flair.',
        openingLines: [
          'Allegro con fuoco! Let us play a sharp, rhythmic opening.',
          'Capablanca once underestimated my initiative. Do not repeat that.',
          'Harmony is pleasant, yet sharp dissonance wins the tactical clash.',
        ],
        blunderLines: [
          'A jarring wrong note! Time to improvise a counter-theme.',
          'You caught my tempo mid-phrase. Well calculated.',
        ],
        brilliantLines: [
          'Fortissimo! Feel the full orchestra crash onto your kingside.',
          'A stinging tactical accent right on the weak beat!',
        ],
        winLines: [
          'A thrilling finale! Every voice resolved into checkmate.',
          'Dynamic tempo from opening prelude to final cadence.',
        ],
        lossLines: [
          'Superb counterpoint! You neutralized every theme I launched.',
          'A masterly performance across the board. Encore?',
        ],
      },
      es: {
        tagline: 'Táctica percusiva y brillantez llena de ritmo',
        bio: 'Jugador de primera categoría que venció al campeón mundial José Raúl Capablanca en una simultánea de 1914, Serguéi Prokófiev ataca con pulso feroz y fantasía táctica.',
        openingLines: [
          '¡Allegro con fuoco! Juguemos una apertura aguda y rítmica.',
          'Capablanca subestimó una vez mi iniciativa. No repitas ese error.',
          'La armonía agrada, pero la disonancia gana el choque táctico.',
        ],
        blunderLines: [
          '¡Una nota falsa estridente! Hora de improvisar un contratema.',
          'Atrapaste mi tempo en plena frase. Bien calculado.',
        ],
        brilliantLines: [
          '¡Fortissimo! Siente a toda la orquesta caer sobre tu flanco de rey.',
          '¡Un acento táctico punzante justo en el compás débil!',
        ],
        winLines: [
          '¡Un final vibrante! Todas las voces resolvieron en mate.',
          'Ritmo dinámico desde el preludio hasta la cadencia final.',
        ],
        lossLines: [
          '¡Contrapunto soberbio! Neutralizaste cada tema que lancé.',
          'Una interpretación magistral sobre el tablero. ¿Otra?',
        ],
      },
    },
  },
  {
    id: 'humphrey-bogart',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Humphrey Bogart',
    era: '1899-1957',
    estimatedElo: 2000,
    eloRange: [1900, 2100],
    tier: 'master',
    initials: 'HB',
    accentToken: 'forest',
    openingBookId: 'positional-endgame',
    style: {
      searchDepth: 9,
      multiPV: 5,
      targetAcpl: 22,
      maxBlunderCp: 75,
      blunderRate: 0.014,
      softmaxTemp: 0.34,
      traits: {
        aggression: 0.2,
        tacticalSharpness: 0.65,
        exchangeAppetite: 0.5,
        positionalControl: 0.8,
        endgamePrecision: 0.85,
        contempt: 0.5,
      },
      timingMs: {
        book: 440,
        recapture: 500,
        normal: 1080,
        complex: 2250,
      },
    },
    copy: {
      en: {
        tagline: 'Street-smart hustler grit and razor endgame craft',
        bio: 'A tournament-strength player and US Chess Federation director who hustled boards in New York before Hollywood stardom, Humphrey Bogart plays tough, unsentimental, practical chess.',
        openingLines: [
          'Of all the chess boards in all the clubs, you walked up to mine.',
          'Forget the romance; show me a sound move on the board.',
          'Play it sharp, kid. I do not give away free pawns.',
        ],
        blunderLines: [
          'Alright, I left the door unlocked on that square. Nice shot.',
          'That stings. Good thing I still have tricks left in the endgame.',
        ],
        brilliantLines: [
          'Here is looking at your exposed king, kid.',
          'Cold, clean, and right on the money.',
        ],
        winLines: [
          'Just business on sixty-four squares. Care to run it back?',
          'Tight endgame, clean finish. Pleasure playing you.',
        ],
        lossLines: [
          'You played like a shark tonight. Hats off to you.',
          'Clean knockout. I owe you a rematch.',
        ],
      },
      es: {
        tagline: 'Temple de club callejero y técnica afilada en finales',
        bio: 'Jugador de nivel de torneo y directivo del ajedrez estadounidense que curtía su juego en Nueva York antes de Hollywood, Humphrey Bogart juega un ajedrez duro, práctico y certero.',
        openingLines: [
          'De todos los tableros en todos los clubes, viniste a sentarte al mío.',
          'Deja el romanticismo; muéstrame una jugada sólida en el tablero.',
          'Juega fino. Aquí nadie regala peones gratis.',
        ],
        blunderLines: [
          'De acuerdo, dejé la puerta abierta en esa casilla. Buen tiro.',
          'Eso dolió. Suerte que aún guardo recursos para el final.',
        ],
        brilliantLines: [
          'Mira cómo quedó expuesto tu rey.',
          'Frío, limpio y directo al blanco.',
        ],
        winLines: [
          'Puro oficio en sesenta y cuatro casillas. ¿Jugamos otra?',
          'Final apretado y remate limpio. Un gusto jugar contigo.',
        ],
        lossLines: [
          'Jugaste como un verdadero tiburón esta noche. Me quito el sombrero.',
          'Golpe limpio. Te debo una revancha.',
        ],
      },
    },
  },
  {
    id: 'marcel-duchamp',
    packId: HISTORICAL_BOT_PACK_ID,
    name: 'Marcel Duchamp',
    era: '1887-1968',
    estimatedElo: 2430,
    eloRange: [2350, 2500],
    tier: 'master',
    initials: 'MD',
    accentToken: 'gold',
    openingBookId: 'avant-garde-master',
    style: {
      searchDepth: 10,
      multiPV: 4,
      targetAcpl: 10,
      maxBlunderCp: 35,
      blunderRate: 0.004,
      softmaxTemp: 0.22,
      traits: {
        aggression: -0.25,
        tacticalSharpness: 0.45,
        exchangeAppetite: 0.4,
        positionalControl: 0.95,
        endgamePrecision: 0.98,
        contempt: 0.15,
      },
      timingMs: {
        book: 520,
        recapture: 560,
        normal: 1320,
        complex: 2800,
      },
    },
    copy: {
      en: {
        tagline: 'Olympiad master precision and endgame opposition',
        bio: 'A four-time French Chess Olympiad master and co-author of a landmark treatise on pawn endgames, Marcel Duchamp treats every move as pure architectural balance and deep endgame truth.',
        openingLines: [
          'While not all artists are chess players, all chess players are artists.',
          'Let us sculpt the pawn structure with quiet precision.',
          'Opposition and sister squares decide more games than fireworks.',
        ],
        blunderLines: [
          'A rare imprecision in the architecture. Let us recalibrate.',
          'You found a concrete flaw in my spatial concept. Commendable.',
        ],
        brilliantLines: [
          'A quiet triangulation that seals the entire position.',
          'Pure geometry: every square now answers to a single plan.',
        ],
        winLines: [
          'Endgame opposition reconciled. Thank you for a refined contest.',
          'Economy of means carried the position cleanly to mate.',
        ],
        lossLines: [
          'An extraordinary achievement! You outplayed a classic master setup.',
          'Remarkable clarity from start to finish. I salute your play.',
        ],
      },
      es: {
        tagline: 'Precisión olímpica y dominio absoluto del final',
        bio: 'Maestro olímpico francés en cuatro ocasiones y coautor de un tratado célebre sobre finales de peones, Marcel Duchamp aborda cada jugada con equilibrio arquitectónico y precisión magistral.',
        openingLines: [
          'No todos los artistas juegan ajedrez, pero todo ajedrecista es artista.',
          'Esculpamos la estructura de peones con precisión silenciosa.',
          'La oposición y las casillas conjugadas deciden más que los fuegos artificiales.',
        ],
        blunderLines: [
          'Una rara imprecisión en la arquitectura. Toca recalibrar.',
          'Encontraste un fallo concreto en mi concepto espacial. Notable.',
        ],
        brilliantLines: [
          'Una triangulación silenciosa que sella toda la posición.',
          'Geometría pura: cada casilla responde ahora a un solo plan.',
        ],
        winLines: [
          'Oposición resuelta en el final. Gracias por una partida tan fina.',
          'La economía de medios condujo la posición limpiamente al mate.',
        ],
        lossLines: [
          '¡Un logro extraordinario! Superaste un esquema de maestro clásico.',
          'Claridad sobresaliente de principio a fin. Saludo tu juego.',
        ],
      },
    },
  },
];

export const HISTORICAL_BOT_PACK: BotPackDefinition = {
  manifest: {
    id: HISTORICAL_BOT_PACK_ID,
    version: '1.0.0',
    name: {
      en: 'Historical Minds',
      es: 'Mentes Históricas',
    },
    description: {
      en: 'Twenty iconic figures calibrated from lively parlor play to Olympiad master technique.',
      es: 'Veinte figuras históricas calibradas desde el salón hasta el nivel de maestro olímpico.',
    },
    accentToken: 'gold',
    botCount: HISTORICAL_BOTS.length,
  },
  bots: HISTORICAL_BOTS,
};

const BOTS_BY_ID = new Map<string, BotProfile>(
  HISTORICAL_BOTS.map((bot) => [bot.id, bot]),
);

export function getBotById(id: string): BotProfile | undefined {
  return BOTS_BY_ID.get(id);
}

export function getBotsByTier(tier: BotTier): BotProfile[] {
  return HISTORICAL_BOTS.filter((bot) => bot.tier === tier);
}

export function pickBotDialogue(
  bot: BotProfile,
  event: BotDialogueEvent,
  locale: Locale,
  rng: () => number = Math.random,
): string {
  const localized = bot.copy[locale] ?? bot.copy.en;
  const poolMap: Record<BotDialogueEvent, string[]> = {
    opening: localized.openingLines,
    blunder: localized.blunderLines,
    brilliant: localized.brilliantLines,
    win: localized.winLines,
    loss: localized.lossLines,
  };
  const lines = poolMap[event];
  if (!lines || lines.length === 0) {
    return localized.tagline;
  }
  const idx = Math.min(lines.length - 1, Math.max(0, Math.floor(rng() * lines.length)));
  return lines[idx];
}
