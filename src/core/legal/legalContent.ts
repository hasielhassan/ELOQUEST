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

export const LEGAL_EFFECTIVE_DATE = '2026-12-26';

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
          heading: '1. Modo local por defecto (sin cuenta)',
          paragraphs: [
            'ELOQUEST funciona en tu navegador por defecto. Tu historial de partidas, tarjetas de repetición espaciada (SM-2), paquetes de tácticas, caché de estudio, estadísticas, preferencias y copias de seguridad JSON se guardan en el almacenamiento local de tu dispositivo (localStorage e IndexedDB) y en la caché sin conexión de la aplicación web progresiva (PWA).',
            'No utilizamos cookies de publicidad, píxeles de seguimiento ni analítica de terceros. Las tipografías se sirven desde la propia aplicación sin solicitudes externas.',
          ],
        },
        {
          heading: '2. Cuenta en la nube opcional (Inicio de sesión con Google)',
          paragraphs: [
            'Si eliges vincular tu perfil con Google para reservar tu identidad, participar en el ranking global o jugar partidas jugador contra jugador (PvP) clasificatorias, cargamos Google Identity Services bajo demanda solo cuando pulsas Iniciar sesión. Los jugadores locales nunca contactan a Google.',
            'Nuestro servidor (Cloudflare Worker) verifica la firma criptográfica RS256 del token de Google con las claves públicas JWKS de Google y descarta de inmediato en memoria cualquier correo electrónico, nombre real o foto de perfil. En nuestra base de datos (Cloudflare D1) almacenamos únicamente:',
          ],
          bullets: [
            'Un identificador interno aleatorio (UUID) y un hash criptográfico unidireccional (HMAC-SHA256 con clave secreta) de tu identificador de Google.',
            'Tu apodo público elegido y una insignia numérica única (por ejemplo, #4829) para diferenciar apodos repetidos. Te recomendamos no usar tu nombre real.',
            'Tus estadísticas públicas de ajedrez: Elo de entrenamiento, Elo PvP verificado, experiencia semanal (XP), victorias, tablas, derrotas y resúmenes de partidas PvP en línea.',
            'Una sola cookie estrictamente necesaria (HttpOnly, Secure, SameSite=Strict) para mantener tu sesión iniciada.',
          ],
        },
        {
          heading: '3. Partidas multijugador en tiempo real',
          paragraphs: [
            'Las partidas en línea entre amigos se coordinan mediante Cloudflare Durable Objects a través de WebSockets cifrados (WSS). Tu dirección IP nunca se expone al oponente. Las salas inactivas se eliminan automáticamente al terminar la partida.',
          ],
        },
        {
          heading: '4. API públicas opcionales de Lichess (solo bajo acción explícita)',
          paragraphs: [
            'Las funciones de exploración de partidas públicas de jugadores, retransmisiones de torneos, estudios públicos y consultas de tablas de finales Syzygy de hasta 7 piezas utilizan las API públicas de solo lectura de Lichess (lichess.org y tablebase.lichess.ovh) únicamente cuando tú inicias la búsqueda o consulta.',
            'ELOQUEST nunca realiza solicitudes pasivas ni en segundo plano a Lichess, no envía cookies ni información personal identificable (PII) y guarda en caché local (IndexedDB) las respuestas para que puedas revisarlas sin conexión. El archivo de Clásicos Maestros incluido y los paquetes de tácticas funcionan 100 % sin conexión.',
          ],
        },
        {
          heading: '5. Proveedores de infraestructura y servicios externos opcionales',
          paragraphs: [
            'Utilizamos Cloudflare (Workers, D1 y Durable Objects) para alojar la aplicación y enrutar solicitudes de red, lo que implica el procesamiento transitorio de direcciones IP en el borde para seguridad y protección frente a ataques DDoS. Google LLC procesa la autenticación solo cuando eliges iniciar sesión con Google, y Lichess recibe solicitudes públicas de solo lectura únicamente cuando utilizas de forma explícita el buscador de Lichess o la consulta de tablas Syzygy.',
          ],
        },
        {
          heading: '6. Retención, eliminación en un clic y derechos',
          paragraphs: [
            'Puedes eliminar permanentemente tu cuenta en la nube en cualquier momento desde Perfil → Ajustes → Eliminar cuenta en la nube. Esta acción borra de inmediato tu perfil y el hash de identidad de Cloudflare D1 y cierra tu sesión sin borrar tu progreso local.',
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
        heading: '1. Local-first mode by default (no account required)',
        paragraphs: [
          'ELOQUEST runs locally in your browser by default. Your game archive, SuperMemo 2 (SM-2) spaced repetition cards, tactical puzzle packs, cached study data, training stats, preferences, and JSON backups remain on your device via localStorage, IndexedDB, and the Progressive Web App (PWA) offline cache.',
          'We do not use advertising cookies, cross-site trackers, or third-party analytics. All fonts are self-hosted with the application.',
        ],
      },
      {
        heading: '2. Optional cloud account (Google Sign-In)',
        paragraphs: [
          'If you choose to sign in with Google to reserve your player identity, join the global leaderboard, or play rated online player-versus-player (PvP) matches, Google Identity Services loads on demand only when you select Sign in. Local and offline players never contact Google.',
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
        heading: '3. Real-time online multiplayer',
        paragraphs: [
          'Online matches coordinate through encrypted WebSockets (WSS) on Cloudflare Durable Objects. Unlike direct peer-to-peer WebRTC, your IP address is never exposed to your opponent. Temporary match room state expires automatically after play.',
        ],
      },
      {
        heading: '4. Optional public Lichess APIs (strictly user-initiated)',
        paragraphs: [
          'Browsing public Lichess player games, tournament broadcasts, public studies, and querying the 7-piece Syzygy endgame tablebase use public, read-only Lichess endpoints (lichess.org and tablebase.lichess.ovh) strictly when you explicitly trigger a search or lookup.',
          'ELOQUEST makes zero passive or background requests to Lichess, sends no cookies or personally identifiable information (PII), and caches responses locally in IndexedDB so repeat lookups work offline. The bundled Master Classics archive and puzzle packs work 100% offline.',
        ],
      },
      {
        heading: '5. Infrastructure sub-processors and optional external services',
        paragraphs: [
          'ELOQUEST is hosted on Cloudflare (Workers, D1, and Durable Objects), which transiently processes network metadata such as IP addresses at the edge for routing and DDoS mitigation. Google LLC processes authentication only when you select Sign in with Google, and Lichess receives read-only public API requests only when you explicitly invoke the Lichess browser or Syzygy tablebase lookup.',
        ],
      },
      {
        heading: '6. Data retention, one-click deletion, and your rights',
        paragraphs: [
          'You can permanently delete your cloud account at any time in one click from Profile → Settings → Delete cloud account. Deletion erases your player record and hashed OAuth link from Cloudflare D1 and clears your session cookie while keeping your local device progress intact.',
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
        'Condiciones claras para usar la academia de ajedrez sin conexión y las funciones opcionales en la nube y multijugador.',
      sections: [
        {
          heading: '1. Servicio tal cual y disponibilidad',
          paragraphs: [
            'ELOQUEST es un proyecto web de entrenamiento de ajedrez ofrecido de forma gratuita y tal cual (as-is), sin garantías de disponibilidad ininterrumpida para los servicios opcionales en la nube (rankings y salas multijugador) ni para las API públicas externas de solo lectura (lichess.org y tablebase.lichess.ovh). Las funciones sin conexión, el archivo de Clásicos Maestros y los paquetes de tácticas permanecen disponibles en tu dispositivo incluso sin acceso a la red.',
          ],
        },
        {
          heading: '2. Juego limpio y conducta aceptable',
          paragraphs: [
            'Al usar apodos públicos, clasificaciones globales, consultas opcionales a API públicas o partidas multijugador en línea, aceptas:',
          ],
          bullets: [
            'No elegir apodos ofensivos, ilegales ni que suplanten a otras personas.',
            'No usar motores de ajedrez (como Stockfish) ni tablas de finales durante partidas PvP clasificatorias contra otros humanos.',
            'No automatizar solicitudes, manipular registros de progreso ni intentar sobrecargar nuestra API, las salas en tiempo real ni los servicios públicos de Lichess.',
          ],
        },
        {
          heading: '3. Moderación y clasificaciones',
          paragraphs: [
            'Nos reservamos el derecho de restablecer tablas semanales, invalidar partidas manipuladas o retirar cuentas en la nube que incumplan las normas de juego limpio.',
          ],
        },
        {
          heading: '4. Licencias de código abierto, datos CC0 y contacto',
          paragraphs: [
            'ELOQUEST integra motores y bibliotecas de código abierto, incluidos Stockfish 19 y Stockfish.js 19 bajo licencia GNU GPLv3, chess.js bajo licencia BSD-2-Clause, y datos abiertos bajo licencia Creative Commons Zero (CC0 1.0) derivados de database.lichess.org y lichess-org/chess-openings. Puedes consultar los créditos completos en la sección de licencias dentro de la aplicación.',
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
      'Clear terms covering the offline chess academy and optional cloud leaderboards and real-time multiplayer.',
    sections: [
      {
        heading: '1. As-is service and availability',
        paragraphs: [
          'ELOQUEST is provided free of charge on an as-is and as-available basis without uptime warranties for optional cloud features (Google Sign-In, global leaderboards, and online multiplayer rooms) or optional external read-only public APIs (lichess.org and tablebase.lichess.ovh). Core offline training features, the Master Classics pack, and tactical puzzle packs continue to work locally on your device even when offline.',
        ],
      },
      {
        heading: '2. Fair play and acceptable use',
        paragraphs: [
          'When using optional cloud profiles, leaderboards, external public API lookups, or online multiplayer, you agree:',
        ],
        bullets: [
          'Not to choose offensive, unlawful, or impersonating display names.',
          'Not to use chess engines (including Stockfish) or endgame tablebases during rated human-versus-human PvP matches.',
          'Not to abuse, scrape, or attempt to spoof leaderboard check-ins, ratings, real-time room APIs, or public Lichess endpoints.',
        ],
      },
      {
        heading: '3. Leaderboards and account moderation',
        paragraphs: [
          'We may reset weekly leagues, reject anomalous check-in submissions, or remove cloud accounts that violate fair-play rules. You can delete your cloud account at any time from Profile settings.',
        ],
      },
      {
        heading: '4. Open-source software, CC0 datasets, and contact',
        paragraphs: [
          'ELOQUEST incorporates open-source software including Stockfish 19 and Stockfish.js 19 (GNU GPLv3), chess.js (BSD-2-Clause), and Creative Commons Zero (CC0 1.0) public-domain chess datasets derived from database.lichess.org and lichess-org/chess-openings. Full attributions are available inside the app under Profile → Settings → Legal and open source.',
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
