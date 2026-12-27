import type { Locale } from '../storage/types';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocument {
  title: string;
  effectiveDate: string;
  subtitle: string;
  sections: LegalSection[];
}

export interface OpenSourceLicenseEntry {
  name: string;
  license: string;
  url: string;
  linkLabel?: Record<Locale, string>;
  notes: Record<Locale, string>;
}

export const LEGAL_EFFECTIVE_DATE = '2026-12-27';

export function getPrivacyPolicy(
  locale: Locale,
  contactEmail = 'privacy@hasielhassan.com',
): LegalDocument {
  if (locale === 'es') {
    return {
      title: 'Política de privacidad: ELOQUEST',
      effectiveDate: LEGAL_EFFECTIVE_DATE,
      subtitle:
        'Diseñada bajo minimización estricta de datos: utilizable sin conexión y sin cuenta, y sin almacenar correos electrónicos ni nombres reales en la nube.',
      sections: [
        {
          heading: '1. Modo local por defecto y paquetes neuronales opcionales',
          paragraphs: [
            'ELOQUEST funciona en tu navegador por defecto. Tu historial de partidas, tarjetas de repetición espaciada SuperMemo 2 (SM-2), paquetes de tácticas, caché de estudio, estadísticas, preferencias y copias de seguridad JSON se guardan en el almacenamiento local de tu dispositivo (localStorage e IndexedDB) y en la caché sin conexión de la aplicación web progresiva (PWA).',
            'Los paquetes neuronales locales opcionales, incluidos el motor humano Maia-2 (licencia MIT), los modelos de entrenamiento local Qwen3 y SmolLM2 (licencia Apache-2.0) y la síntesis de voz neuronal Kokoro (licencia Apache-2.0), solo se descargan si los activas de forma explícita. Todos los pesos de los modelos permanecen guardados localmente en IndexedDB o en la Cache API de tu navegador y se ejecutan en tu dispositivo sin enviar tus partidas a servidores externos.',
            'No utilizamos cookies de publicidad, píxeles de seguimiento ni analítica de terceros. Las tipografías se sirven desde la propia aplicación sin solicitudes externas.',
          ],
        },
        {
          heading: '2. Cuenta en la nube opcional (Inicio de sesión con Google)',
          paragraphs: [
            'Si eliges vincular tu perfil con Google para reservar tu identidad, participar en el ranking global, jugar partidas jugador contra jugador (PvP) clasificatorias o partidas por correspondencia diaria, cargamos Google Identity Services bajo demanda solo cuando pulsas Iniciar sesión. Los jugadores locales nunca contactan a Google.',
            'Nuestro servidor (Cloudflare Worker) verifica la firma criptográfica RS256 del token de Google con las claves públicas JSON Web Key Sets (JWKS) de Google y descarta de inmediato en memoria cualquier correo electrónico, nombre real o foto de perfil. En nuestra base de datos (Cloudflare D1) almacenamos únicamente:',
          ],
          bullets: [
            'Un identificador interno aleatorio (UUID) y un hash criptográfico unidireccional (HMAC-SHA256 con clave secreta) de tu identificador de Google.',
            'Tu apodo público elegido y una insignia numérica única (por ejemplo, #4829) para diferenciar apodos repetidos. Te recomendamos no usar tu nombre real.',
            'Tus estadísticas públicas de ajedrez: Elo de entrenamiento, Elo PvP verificado, experiencia semanal (XP), victorias, tablas, derrotas y resúmenes de partidas PvP en línea.',
            'Una sola cookie estrictamente necesaria (HttpOnly, Secure, SameSite=Strict) para mantener tu sesión iniciada.',
          ],
        },
        {
          heading: '3. Multijugador en tiempo real y ajedrez por correspondencia diaria',
          paragraphs: [
            'Las partidas en tiempo real entre amigos (incluidas las salas de Niebla de Guerra con ocultación del tablero en el servidor) se coordinan mediante Cloudflare Durable Objects a través de WebSockets cifrados (WSS). Tu dirección IP nunca se expone al oponente y las salas inactivas se eliminan automáticamente al terminar la partida.',
            'Las partidas de ajedrez por correspondencia diaria se almacenan en Cloudflare D1 sin ninguna información personal identificable (PII) y sin direcciones de correo electrónico. Guardamos únicamente identificadores UUID anónimos, apodos públicos, jugadas, plazos de turno y tus árboles opcionales de jugadas condicionales. Nunca enviamos alertas por correo electrónico; los avisos de turno aparecen solo dentro de la aplicación.',
          ],
        },
        {
          heading: '4. Resúmenes opcionales con Cloudflare Workers AI (con límite estricto)',
          paragraphs: [
            'Los usuarios con sesión iniciada pueden solicitar de forma voluntaria resúmenes breves posteriores a la partida generados con Cloudflare Workers AI. Esta función tiene un límite diario estricto por usuario y un límite global diario para mantener el servicio dentro de la cuota gratuita.',
            'Cada solicitud envía exclusivamente métricas estructuradas de la partida (nombre de la apertura, porcentajes de precisión, recuento de errores graves, imprecisiones, jugadas brillantes, puntos de inflexión y resultado). Nunca enviamos cadenas FEN sin procesar, correos electrónicos ni nombres reales, y Cloudflare Workers AI no utiliza tus datos para entrenar modelos.',
            'En Cloudflare D1 registramos únicamente un contador numérico diario por UUID anónimo para aplicar el límite diario, que se purga automáticamente tras 30 días.',
          ],
        },
        {
          heading: '5. API públicas opcionales de Lichess (solo bajo acción explícita)',
          paragraphs: [
            'Las funciones de exploración de partidas públicas de jugadores, retransmisiones de torneos, estudios públicos y consultas de tablas de finales Syzygy de hasta 7 piezas utilizan las interfaces de programación de aplicaciones (API) públicas de solo lectura de Lichess (lichess.org y tablebase.lichess.ovh) únicamente cuando tú inicias la búsqueda o consulta.',
            'ELOQUEST nunca realiza solicitudes pasivas ni en segundo plano a Lichess, no envía cookies ni PII y guarda en caché local (IndexedDB) las respuestas para que puedas revisarlas sin conexión. El archivo de Clásicos Maestros incluido y los paquetes de tácticas funcionan 100 % sin conexión.',
          ],
        },
        {
          heading: '6. Proveedores de infraestructura y servicios externos opcionales',
          paragraphs: [
            'Utilizamos Cloudflare (Workers, D1, Durable Objects y Workers AI opcional) para alojar la aplicación y enrutar solicitudes de red, lo que implica el procesamiento transitorio de direcciones IP en el borde para seguridad y protección frente a ataques DDoS. Google LLC procesa la autenticación solo cuando eliges iniciar sesión con Google, y Lichess recibe solicitudes públicas de solo lectura únicamente cuando utilizas de forma explícita el buscador de Lichess o la consulta de tablas Syzygy.',
          ],
        },
        {
          heading: '7. Retención, eliminación en un clic y derechos',
          paragraphs: [
            'Puedes eliminar permanentemente tu cuenta en la nube en cualquier momento desde Perfil → Ajustes → Eliminar cuenta en la nube. Esta acción borra de inmediato tu perfil, el hash de identidad y tus jugadas condicionales de Cloudflare D1, anonimiza tus asientos en partidas diarias y cierra tu sesión sin borrar tu progreso local.',
            'Además, las cuentas en la nube inactivas durante más de 18 meses se purgan automáticamente mediante una tarea programada semanal.',
            `Este servicio está dirigido a usuarios mayores de 13 años (o la edad mínima de consentimiento digital en tu jurisdicción). Para solicitudes o preguntas de privacidad, escribe a ${contactEmail}.`,
          ],
        },
      ],
    };
  }

  return {
    title: 'Privacy Policy: ELOQUEST',
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    subtitle:
      'Built on strict data minimization: usable offline with no account required, and zero email addresses or real names stored in the cloud database.',
    sections: [
      {
        heading: '1. Local-first mode by default and opt-in local neural packs',
        paragraphs: [
          'ELOQUEST runs locally in your browser by default. Your game archive, SuperMemo 2 (SM-2) spaced repetition cards, tactical puzzle packs, cached study data, training stats, preferences, and JSON backups remain on your device via localStorage, IndexedDB, and the Progressive Web App (PWA) offline cache.',
          'Optional local neural packs, including the Maia-2 human-like engine (MIT license), Qwen3 and SmolLM2 local coaching models (Apache-2.0 license), and Kokoro neural Text-to-Speech (TTS, Apache-2.0 license), download only when you explicitly opt in. Model weights are stored locally in your browser IndexedDB or Cache API and execute entirely on your device without sending game data off-device.',
          'We do not use advertising cookies, cross-site trackers, or third-party analytics. All fonts are self-hosted with the application.',
        ],
      },
      {
        heading: '2. Optional cloud account (Google Sign-In)',
        paragraphs: [
          'If you choose to sign in with Google to reserve your player identity, join the global leaderboard, play rated online player-versus-player (PvP) matches, or play Daily Correspondence Chess, Google Identity Services loads on demand only when you select Sign in. Local and offline players never contact Google.',
          'Our Cloudflare Worker verifies Google RS256 ID tokens against Google public JSON Web Key Sets (JWKS) and discards any email address, real name, or avatar photo immediately in memory. In Cloudflare D1, we store strictly:',
        ],
        bullets: [
          'A random internal UUID and a one-way keyed cryptographic hash (HMAC-SHA256) of your Google subject identifier.',
          'Your chosen public display name and a unique numeric discriminator badge (for example, #4829) so duplicate display names stay distinct. Choose a nickname rather than your real name.',
          'Your public chess stats: training Elo, server-verified PvP Elo, weekly experience points (XP), win, draw, and loss counts, and compact verified PvP match summaries.',
          'A single strictly necessary authentication cookie (HttpOnly, Secure, SameSite=Strict) set only after you sign in.',
        ],
      },
      {
        heading: '3. Real-time multiplayer and Daily Correspondence Chess',
        paragraphs: [
          'Real-time online matches (including Fog of War rooms with server-side board masking) coordinate through encrypted WebSockets (WSS) on Cloudflare Durable Objects. Unlike direct peer-to-peer WebRTC, your IP address is never exposed to your opponent, and temporary match room state expires automatically after play.',
          'Daily Correspondence Chess games are stored in Cloudflare D1 with zero Personally Identifiable Information (PII) and zero email addresses. We store only anonymous player UUIDs, public display names, game moves, move deadlines, and your optional pre-programmed conditional move trees. We never collect email addresses or send email notifications; turn indicators appear strictly inside the app.',
        ],
      },
      {
        heading: '4. Optional strictly capped Cloudflare Workers AI summaries',
        paragraphs: [
          'Signed-in cloud players may opt in to generate concise post-game coaching summaries powered by Cloudflare Workers Artificial Intelligence (AI). Usage is strictly capped per user per day and globally each day to stay within free-tier capacity.',
          'Requests transmit only compact structured game metrics (opening name, accuracy percentages, blunder, mistake, and brilliant counts, turning-point notes, and result). We never send raw board FEN strings, email addresses, or real names, and user data is never used to train AI models.',
          'Cloudflare D1 stores only a numeric daily summary counter per anonymous UUID to enforce the daily cap, and counters older than 30 days are automatically purged.',
        ],
      },
      {
        heading: '5. Optional public Lichess APIs (strictly user-initiated)',
        paragraphs: [
          'Browsing public Lichess player games, tournament broadcasts, public studies, and querying the 7-piece Syzygy endgame tablebase use public, read-only Lichess Application Programming Interfaces (APIs) at lichess.org and tablebase.lichess.ovh strictly when you explicitly trigger a search or lookup.',
          'ELOQUEST makes zero passive or background requests to Lichess, sends no cookies or PII, and caches responses locally in IndexedDB so repeat lookups work offline. The bundled Master Classics archive and puzzle packs work 100% offline.',
        ],
      },
      {
        heading: '6. Infrastructure sub-processors and optional external services',
        paragraphs: [
          'ELOQUEST is hosted on Cloudflare (Workers, D1, Durable Objects, and optional Workers AI), which transiently processes network metadata such as IP addresses at the edge for routing and DDoS mitigation. Google LLC processes authentication only when you select Sign in with Google, and Lichess receives read-only public API requests only when you explicitly invoke the Lichess browser or Syzygy tablebase lookup.',
        ],
      },
      {
        heading: '7. Data retention, one-click deletion, and your rights',
        paragraphs: [
          'You can permanently delete your cloud account at any time in one click from Profile → Settings → Delete cloud account. Deletion erases your player record, hashed OAuth link, and saved daily conditional moves from Cloudflare D1, anonymizes your daily game seat references, and clears your session cookie while keeping your local device progress intact.',
          'Cloud accounts with no activity for 18 months are purged automatically by a weekly cleanup job.',
          `ELOQUEST is not directed to children under 13 (or the minimum digital consent age in your region). For privacy questions or data requests, contact ${contactEmail}.`,
        ],
      },
    ],
  };
}

export function getTermsOfService(
  locale: Locale,
  contactEmail = 'privacy@hasielhassan.com',
): LegalDocument {
  if (locale === 'es') {
    return {
      title: 'Términos de servicio: ELOQUEST',
      effectiveDate: LEGAL_EFFECTIVE_DATE,
      subtitle:
        'Condiciones claras para usar la academia de ajedrez sin conexión, los paquetes neuronales locales y las funciones opcionales en la nube y multijugador.',
      sections: [
        {
          heading: '1. Servicio tal cual y disponibilidad',
          paragraphs: [
            'ELOQUEST es un proyecto web de entrenamiento de ajedrez ofrecido de forma gratuita y tal cual (as-is), sin garantías de disponibilidad ininterrumpida para los servicios opcionales en la nube (rankings, salas multijugador en vivo, partidas por correspondencia diaria y resúmenes opcionales con Cloudflare Workers AI con límite diario) ni para las API públicas externas de solo lectura (lichess.org y tablebase.lichess.ovh). Las funciones sin conexión, el archivo de Clásicos Maestros, los paquetes de tácticas y los paquetes neuronales locales descargados permanecen disponibles en tu dispositivo incluso sin acceso a la red.',
          ],
        },
        {
          heading: '2. Juego limpio y conducta aceptable',
          paragraphs: [
            'Al usar apodos públicos, clasificaciones globales, partidas por correspondencia diaria, consultas opcionales a API públicas o partidas multijugador en línea, aceptas:',
          ],
          bullets: [
            'No elegir apodos ofensivos, ilegales ni que suplanten a otras personas.',
            'No usar motores de ajedrez (como Stockfish o Maia-2) ni tablas de finales durante partidas PvP en vivo o por correspondencia contra otros humanos.',
            'No automatizar solicitudes, eludir límites diarios de resúmenes IA, manipular registros de progreso ni intentar sobrecargar nuestra API, las salas en tiempo real, Cloudflare D1 o los servicios públicos de Lichess.',
          ],
        },
        {
          heading: '3. Moderación, plazos diarios y clasificaciones',
          paragraphs: [
            'Nos reservamos el derecho de restablecer tablas semanales, invalidar partidas manipuladas o retirar cuentas en la nube que incumplan las normas de juego limpio. En el ajedrez por correspondencia diaria, los plazos vencidos se resuelven automáticamente por tiempo agotado.',
          ],
        },
        {
          heading: '4. Licencias de código abierto, modelos neuronales, datos CC0 y contacto',
          paragraphs: [
            'ELOQUEST integra software y modelos de código abierto, incluidos Stockfish 19 y Stockfish.js 19 (GNU GPLv3), chess.js (BSD-2-Clause), Maia-2 (MIT), Qwen3, SmolLM2 y Kokoro TTS (Apache-2.0), además de datos públicos bajo licencia Creative Commons Zero (CC0 1.0) derivados de database.lichess.org y lichess-org/chess-openings. Puedes consultar los créditos completos en la sección de licencias dentro de la aplicación.',
            `Si tienes preguntas sobre estos términos, escribe a ${contactEmail}.`,
          ],
        },
      ],
    };
  }

  return {
    title: 'Terms of Service: ELOQUEST',
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    subtitle:
      'Clear terms covering the offline chess academy, opt-in local neural packs, and optional cloud leaderboards, Daily Chess, and real-time multiplayer.',
    sections: [
      {
        heading: '1. As-is service and availability',
        paragraphs: [
          'ELOQUEST is provided free of charge on an as-is and as-available basis without uptime warranties for optional cloud features (Google Sign-In, global leaderboards, real-time multiplayer rooms, Daily Correspondence Chess, and strictly capped Cloudflare Workers AI summaries) or optional external read-only public APIs (lichess.org and tablebase.lichess.ovh). Core offline training features, the Master Classics pack, tactical puzzle packs, and downloaded local neural packs continue to work locally on your device even when offline.',
        ],
      },
      {
        heading: '2. Fair play and acceptable use',
        paragraphs: [
          'When using optional cloud profiles, leaderboards, Daily Correspondence Chess, external public API lookups, or online multiplayer, you agree:',
        ],
        bullets: [
          'Not to choose offensive, unlawful, or impersonating display names.',
          'Not to use chess engines (including Stockfish or Maia-2) or endgame tablebases during live or daily human-versus-human matches.',
          'Not to abuse, scrape, bypass daily AI summary quotas, or attempt to spoof leaderboard check-ins, ratings, real-time room APIs, daily game APIs, or public Lichess endpoints.',
        ],
      },
      {
        heading: '3. Leaderboards, daily deadlines, and account moderation',
        paragraphs: [
          'We may reset weekly leagues, reject anomalous check-in submissions, or remove cloud accounts that violate fair-play rules. Overdue Daily Correspondence Chess turns resolve automatically by timeout. You can delete your cloud account at any time from Profile settings.',
        ],
      },
      {
        heading: '4. Open-source software, neural models, CC0 datasets, and contact',
        paragraphs: [
          'ELOQUEST incorporates open-source software and models including Stockfish 19 and Stockfish.js 19 (GNU GPLv3), chess.js (BSD-2-Clause), Maia-2 (MIT), Qwen3, SmolLM2, and Kokoro TTS (Apache-2.0), and Creative Commons Zero (CC0 1.0) public-domain chess datasets derived from database.lichess.org and lichess-org/chess-openings. Full attributions are available inside the app under Profile → Settings → Legal and open source.',
          `Send questions about these terms to ${contactEmail}.`,
        ],
      },
    ],
  };
}

export const OPEN_SOURCE_LICENSES: OpenSourceLicenseEntry[] = [
  {
    name: 'Stockfish 19',
    license: 'GNU GPLv3',
    url: 'https://github.com/official-stockfish/Stockfish',
    linkLabel: {
      en: 'View Stockfish source repository',
      es: 'Ver repositorio fuente de Stockfish',
    },
    notes: {
      en: 'Open-source UCI chess engine powering local AI opponents and MultiPV game analysis. Full GPLv3 source code is publicly available upstream.',
      es: 'Motor de ajedrez UCI de código abierto para rivales IA locales y análisis MultiPV. El código fuente GPLv3 completo está disponible públicamente.',
    },
  },
  {
    name: 'Stockfish.js 19 (WASM by Chess.com, LLC)',
    license: 'GNU GPLv3',
    url: 'https://github.com/nmrugg/stockfish.js',
    linkLabel: {
      en: 'View Stockfish.js WASM repository',
      es: 'Ver repositorio de Stockfish.js WASM',
    },
    notes: {
      en: 'WebAssembly and Web Worker build of Stockfish 19 (lite single-threaded) bundled for offline browser execution under GNU GPLv3.',
      es: 'Compilación WebAssembly y Web Worker de Stockfish 19 (lite de un hilo) incluida para ejecución local sin conexión bajo GNU GPLv3.',
    },
  },
  {
    name: 'Maia-2 Neural Chess Engine (Opt-In Local Pack)',
    license: 'MIT',
    url: 'https://github.com/CSSLab/maia2',
    linkLabel: {
      en: 'View Maia-2 repository',
      es: 'Ver repositorio de Maia-2',
    },
    notes: {
      en: 'Optional human-like neural chess opponent downloaded only on explicit opt-in and stored locally in browser IndexedDB or Cache API.',
      es: 'Rival neuronal de estilo humano opcional que solo se descarga si el usuario lo activa y se guarda localmente en IndexedDB o Cache API.',
    },
  },
  {
    name: 'Qwen3 & SmolLM2 Local Coach Models (Opt-In Local Pack)',
    license: 'Apache-2.0',
    url: 'https://huggingface.co/Qwen',
    linkLabel: {
      en: 'View Qwen and SmolLM2 model cards',
      es: 'Ver fichas de modelos Qwen y SmolLM2',
    },
    notes: {
      en: 'Optional small open-weight Large Language Models (LLMs) downloaded only on user request and executed locally in browser storage for private offline coaching explanations.',
      es: 'Modelos de lenguaje pequeños opcionales de pesos abiertos descargados solo a petición del usuario y ejecutados localmente en el navegador para explicaciones sin conexión.',
    },
  },
  {
    name: 'Kokoro Neural TTS (Opt-In Local Pack)',
    license: 'Apache-2.0',
    url: 'https://huggingface.co/hexgrad/Kokoro-82M',
    linkLabel: {
      en: 'View Kokoro TTS model card',
      es: 'Ver ficha del modelo Kokoro TTS',
    },
    notes: {
      en: 'Optional on-device neural Text-to-Speech voice pack stored locally in browser IndexedDB or Cache API for spoken move announcements and coaching narration.',
      es: 'Paquete opcional de síntesis de voz neuronal en el dispositivo almacenado localmente en IndexedDB o Cache API para narrar jugadas y explicaciones.',
    },
  },
  {
    name: 'chess.js',
    license: 'BSD-2-Clause',
    url: 'https://github.com/jhlywa/chess.js',
    linkLabel: {
      en: 'View chess.js repository',
      es: 'Ver repositorio de chess.js',
    },
    notes: {
      en: 'FIDE-compliant chess move generation, validation, FEN, and PGN parsing on both client and Durable Object server.',
      es: 'Generación y validación de jugadas FIDE, FEN y PGN en el cliente y en el servidor Durable Object.',
    },
  },
  {
    name: 'Lichess Open Database (Puzzles & Public Datasets)',
    license: 'CC0 1.0 Public Domain',
    url: 'https://database.lichess.org',
    linkLabel: {
      en: 'Visit Lichess Open Database',
      es: 'Visitar base de datos abierta de Lichess',
    },
    notes: {
      en: 'Creative Commons Zero (CC0 1.0) public-domain puzzle and game datasets inspiring ELOQUEST offline tiered puzzle packs.',
      es: 'Conjuntos de datos públicos Creative Commons Zero (CC0 1.0) de tácticas y partidas que inspiran los paquetes sin conexión de ELOQUEST.',
    },
  },
  {
    name: 'Lichess Chess Openings (ECO Dataset)',
    license: 'CC0 1.0 Public Domain',
    url: 'https://github.com/lichess-org/chess-openings',
    linkLabel: {
      en: 'View Lichess chess-openings repository',
      es: 'Ver repositorio lichess-org/chess-openings',
    },
    notes: {
      en: 'Encyclopaedia of Chess Openings (ECO) nomenclature and opening book lines released under CC0 1.0 Public Domain.',
      es: 'Nomenclatura ECO y líneas de aperturas publicadas bajo licencia CC0 1.0 Dominio Público.',
    },
  },
  {
    name: 'Lichess Public API & Syzygy 7-Piece Tablebase',
    license: 'AGPLv3 / Public Read-Only API',
    url: 'https://lichess.org/api',
    linkLabel: {
      en: 'View Lichess API documentation',
      es: 'Ver documentación de la API de Lichess',
    },
    notes: {
      en: 'Optional, strictly user-initiated read-only endpoints (lichess.org and tablebase.lichess.ovh) for browsing public games, broadcasts, studies, and 7-piece Syzygy endgames.',
      es: 'Servicios públicos opcionales de solo lectura activados solo por el usuario (lichess.org y tablebase.lichess.ovh) para partidas públicas, retransmisiones, estudios y finales Syzygy de 7 piezas.',
    },
  },
  {
    name: 'Lucide Icons',
    license: 'ISC',
    url: 'https://lucide.dev',
    linkLabel: {
      en: 'Visit Lucide documentation',
      es: 'Visitar documentación de Lucide',
    },
    notes: {
      en: 'Open-source SVG iconography used across the interface.',
      es: 'Iconografía SVG de código abierto utilizada en toda la interfaz.',
    },
  },
  {
    name: 'Fontsource (DM Sans, Plus Jakarta Sans, JetBrains Mono)',
    license: 'SIL OFL 1.1',
    url: 'https://fontsource.org',
    linkLabel: {
      en: 'Visit Fontsource website',
      es: 'Visitar sitio web de Fontsource',
    },
    notes: {
      en: 'Self-hosted open-source typography bundled directly with the PWA so zero font requests leave your device.',
      es: 'Tipografías de código abierto autoalojadas directamente en la PWA para evitar solicitudes externas.',
    },
  },
];
