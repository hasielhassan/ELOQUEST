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
  notes: Record<Locale, string>;
}

export const LEGAL_EFFECTIVE_DATE = '2026-12-22';

export function getPrivacyPolicy(
  locale: Locale,
  contactEmail = 'privacy@hasielhassan.com',
): LegalDocument {
  if (locale === 'es') {
    return {
      title: 'Política de Privacidad — ELOQUEST',
      effectiveDate: LEGAL_EFFECTIVE_DATE,
      subtitle:
        'Diseñada bajo minimización estricta de datos: 100% utilizable offline sin cuenta, y cero correos electrónicos o nombres reales almacenados en la nube.',
      sections: [
        {
          heading: '1. Modo Local por Defecto (Sin Cuenta)',
          paragraphs: [
            'ELOQUEST funciona completamente en tu navegador por defecto. Tu historial de partidas, tarjetas de repetición espaciada (SM-2), estadísticas, preferencias y copias de seguridad JSON se guardan únicamente en el almacenamiento local de tu dispositivo (localStorage) y en la caché offline de la PWA.',
            'No utilizamos cookies de publicidad, píxeles de seguimiento ni analítica de terceros. Las tipografías se sirven directamente desde nuestra propia aplicación sin solicitudes externas.',
          ],
        },
        {
          heading: '2. Cuenta en la Nube Opcional (Inicio de Sesión con Google)',
          paragraphs: [
            'Si decides vincular opcionalmente tu perfil con Google para reservar tu identidad, unirte al ranking global o jugar partidas PvP clasificatorias, cargamos el botón oficial de Google Identity Services bajo demanda únicamente cuando haces clic en Iniciar sesión (los usuarios locales/offline nunca contactan a Google).',
            'Nuestro servidor (Cloudflare Worker) verifica criptográficamente la firma RS256 del token de Google con las claves públicas de Google y descarta inmediatamente en memoria cualquier correo electrónico, nombre real o foto de perfil. En nuestra base de datos (Cloudflare D1) almacenamos exclusivamente:',
          ],
          bullets: [
            'Un identificador interno aleatorio (UUID) y un hash criptográfico unidireccional (HMAC-SHA256 con clave secreta) de tu identificador de Google.',
            'Tu apodo público elegido (Display Name) y una insignia numérica única (por ejemplo, #4829) para diferenciar nombres duplicados. Te recomendamos no usar tu nombre real.',
            'Tus estadísticas públicas de ajedrez: ELO de entrenamiento, ELO PvP verificado, XP semanal, victorias/tablas/derrotas y resumen de partidas PvP en línea.',
            'Una única cookie estrictamente necesaria (HttpOnly, Secure, SameSite=Lax) para mantener tu sesión iniciada.',
          ],
        },
        {
          heading: '3. Partidas Multijugador en Tiempo Real',
          paragraphs: [
            'Las partidas en línea entre amigos se coordinan mediante Cloudflare Durable Objects a través de WebSockets cifrados (WSS). Tu dirección IP nunca se expone al oponente. Las salas inactivas se eliminan automáticamente una vez concluida la partida.',
          ],
        },
        {
          heading: '4. Proveedores de Infraestructura',
          paragraphs: [
            'Utilizamos Cloudflare (Workers, D1 y Durable Objects) para alojar la aplicación y procesar solicitudes de red (lo que implica el procesamiento transitorio de direcciones IP en el borde para seguridad y mitigación DDoS) y Google LLC únicamente cuando eliges iniciar sesión con Google.',
          ],
        },
        {
          heading: '5. Retención, Eliminación en 1 Clic y Derechos',
          paragraphs: [
            'Puedes eliminar permanentemente tu cuenta en la nube en cualquier momento con un solo clic desde Perfil → Ajustes → Eliminar Cuenta en la Nube. Esto borra inmediatamente tu perfil y hash de identidad de Cloudflare D1 y cierra tu sesión.',
            'Además, las cuentas en la nube inactivas durante más de 18 meses se purgan automáticamente mediante una tarea programada semanal.',
            `Este servicio está dirigido a usuarios mayores de 13 años (o la edad mínima aplicable en tu jurisdicción). Para solicitudes de privacidad o preguntas, escríbenos a ${contactEmail}.`,
          ],
        },
      ],
    };
  }

  return {
    title: 'Privacy Policy — ELOQUEST',
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    subtitle:
      'Built on strict data minimization: 100% usable offline with no account required, and zero email addresses or real names stored in our cloud database.',
    sections: [
      {
        heading: '1. Local-First by Default (No Account Required)',
        paragraphs: [
          'ELOQUEST runs locally in your browser by default. Your local game archive, SM-2 spaced repetition cards, training stats, preferences, and JSON backups stay on your device via localStorage and the PWA offline cache.',
          'We do not use advertising cookies, cross-site trackers, or third-party analytics. All fonts are self-hosted directly with the application.',
        ],
      },
      {
        heading: '2. Optional Cloud Account (Google Sign-In)',
        paragraphs: [
          'If you optionally choose to sign in with Google to reserve your player identity, check in to the global leaderboard, or play rated online PvP matches, Google Identity Services is loaded on demand only when you click Sign In (local/offline players never contact Google).',
          'Our Cloudflare Worker cryptographically verifies Google’s RS256 ID token against Google’s public JWKS keys and immediately discards any email address, real name, or avatar photo in memory. In our database (Cloudflare D1), we store strictly:',
        ],
        bullets: [
          'A random internal UUID and a one-way keyed cryptographic hash (HMAC-SHA256) of your Google subject identifier.',
          'Your chosen public display name and a unique numeric discriminator badge (e.g., #4829) so duplicate display names are clearly distinguished. Please choose a nickname rather than your real name.',
          'Your public chess stats: training Elo, server-verified PvP Elo, weekly XP, win/draw/loss counts, and compact verified PvP match summaries.',
          'A single strictly-necessary authentication cookie (HttpOnly, Secure, SameSite=Lax) set only after you explicitly sign in.',
        ],
      },
      {
        heading: '3. Real-Time Online Multiplayer',
        paragraphs: [
          'Online matches are coordinated through encrypted WebSockets on Cloudflare Durable Objects. Unlike direct peer-to-peer WebRTC, your IP address is never shared with your opponent. Temporary match room state expires automatically after play.',
        ],
      },
      {
        heading: '4. Infrastructure Sub-Processors',
        paragraphs: [
          'ELOQUEST is hosted on Cloudflare (Workers, D1, and Durable Objects), which transiently processes network metadata such as IP addresses at the edge for routing and DDoS protection. Google LLC processes authentication only when you explicitly click Sign in with Google.',
        ],
      },
      {
        heading: '5. Data Retention, 1-Click Deletion & Your Rights',
        paragraphs: [
          'You can permanently delete your cloud account at any time in 1 click from Profile → Cloud Identity → Delete Cloud Account. Deletion immediately erases your player record and hashed OAuth link from Cloudflare D1 and clears your session cookie without erasing your local device progress.',
          'Inactive cloud accounts with no activity for 18 months are automatically purged by a weekly cleanup job.',
          `ELOQUEST is not directed to children under 13 (or the minimum digital consent age in your region). For any privacy questions or data requests, contact ${contactEmail}.`,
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
      title: 'Términos de Servicio — ELOQUEST',
      effectiveDate: LEGAL_EFFECTIVE_DATE,
      subtitle:
        'Reglas simples y claras para el uso de la academia local y las funciones opcionales en la nube y multijugador.',
      sections: [
        {
          heading: '1. Servicio "Tal Cual" y Disponibilidad',
          paragraphs: [
            'ELOQUEST es un proyecto web de entrenamiento de ajedrez ofrecido de forma gratuita y "tal cual" (as-is), sin garantías de disponibilidad ininterrumpida para los servicios opcionales en la nube (rankings y salas multijugador). Las funciones offline permanecen disponibles en tu dispositivo incluso si los servicios en la nube están en pausa.',
          ],
        },
        {
          heading: '2. Juego Limpio y Conducta',
          paragraphs: [
            'Al usar nombres públicos, clasificaciones globales o partidas multijugador en línea, aceptas:',
          ],
          bullets: [
            'No elegir apodos ofensivos, ilegales ni que suplanten a otras personas.',
            'No usar motores de ajedrez (como Stockfish) ni asistencia externa durante partidas PvP clasificatorias contra otros humanos.',
            'No automatizar solicitudes, manipular check-ins ni intentar sobrecargar la API o las salas en tiempo real.',
          ],
        },
        {
          heading: '3. Moderación y Rankings',
          paragraphs: [
            'Nos reservamos el derecho de restablecer tablas semanales, invalidar partidas manipuladas o suspender cuentas en la nube que incumplan las normas de juego limpio.',
          ],
        },
        {
          heading: '4. Licencias de Código Abierto y Contacto',
          paragraphs: [
            'ELOQUEST integra motores y bibliotecas de código abierto, incluido Stockfish 19 bajo licencia GNU GPLv3 y chess.js bajo licencia BSD-2-Clause. Puedes consultar los créditos completos en la sección Licencias de la aplicación.',
            `Si tienes dudas sobre estos términos, escríbenos a ${contactEmail}.`,
          ],
        },
      ],
    };
  }

  return {
    title: 'Terms of Service — ELOQUEST',
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    subtitle:
      'Plain-English terms covering the offline chess academy and optional cloud leaderboards & real-time multiplayer.',
    sections: [
      {
        heading: '1. "As-Is" Service & Availability',
        paragraphs: [
          'ELOQUEST is provided free of charge on an "as-is" and "as-available" basis without uptime warranties for optional cloud features (Google Sign-In, global leaderboards, and online multiplayer rooms). Core offline training features continue to work locally on your device even if cloud services are unavailable.',
        ],
      },
      {
        heading: '2. Fair Play & Acceptable Use',
        paragraphs: [
          'When using optional cloud profiles, leaderboards, or online multiplayer, you agree:',
        ],
        bullets: [
          'Not to choose offensive, unlawful, or impersonating display names.',
          'Not to use chess engines (including Stockfish) or outside assistance during rated human-vs-human PvP matches.',
          'Not to abuse, scrape, or attempt to spoof leaderboard check-ins, ratings, or real-time room APIs.',
        ],
      },
      {
        heading: '3. Leaderboards & Account Moderation',
        paragraphs: [
          'We may reset weekly leagues, reject anomalous check-in submissions, or remove cloud accounts that violate fair-play rules. You may delete your cloud account at any time from your Profile settings.',
        ],
      },
      {
        heading: '4. Open-Source Software & Contact',
        paragraphs: [
          'ELOQUEST incorporates open-source software including Stockfish 19 (GNU GPLv3) and chess.js (BSD-2-Clause). Full license attributions are available inside the app under Settings → Legal & Open Source.',
          `Questions about these terms can be directed to ${contactEmail}.`,
        ],
      },
    ],
  };
}

export const OPEN_SOURCE_LICENSES: OpenSourceLicenseEntry[] = [
  {
    name: 'Stockfish 19 (WASM)',
    license: 'GNU GPLv3',
    url: 'https://github.com/official-stockfish/Stockfish',
    notes: {
      en: 'UCI chess engine running locally inside a browser Web Worker for AI play and MultiPV analysis. Full GPLv3 source code is publicly available upstream.',
      es: 'Motor de ajedrez UCI ejecutado localmente en un Web Worker para partidas IA y análisis MultiPV. El código fuente GPLv3 completo está disponible públicamente.',
    },
  },
  {
    name: 'chess.js',
    license: 'BSD-2-Clause',
    url: 'https://github.com/jhlywa/chess.js',
    notes: {
      en: 'FIDE-compliant chess move generation, validation, FEN, and PGN parsing on both client and Durable Object server.',
      es: 'Generación y validación de jugadas FIDE, FEN y PGN tanto en el cliente como en el servidor Durable Object.',
    },
  },
  {
    name: 'Lucide Icons',
    license: 'ISC',
    url: 'https://lucide.dev',
    notes: {
      en: 'Clean open-source SVG iconography used across the interface.',
      es: 'Iconografía SVG de código abierto utilizada en toda la interfaz.',
    },
  },
  {
    name: 'Fontsource (DM Sans, Plus Jakarta Sans, JetBrains Mono)',
    license: 'SIL OFL 1.1',
    url: 'https://fontsource.org',
    notes: {
      en: 'Self-hosted open-source typography bundled directly with the PWA so zero font requests leave your device.',
      es: 'Tipografías de código abierto autoalojadas directamente en la PWA para evitar solicitudes externas.',
    },
  },
];
