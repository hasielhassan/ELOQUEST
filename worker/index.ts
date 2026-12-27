/**
 * ELOQUEST Cloudflare Worker Entrypoint.
 * Serves /api/*, /privacy, /terms, /es/privacy, /es/terms, Durable Object MatchRooms,
 * weekly retention cleanup cron, edge HTMLRewriter SEO metadata for clean SPA routes,
 * and genuine HTTP 404 responses for unknown non-asset paths.
 */

import type { Locale } from '../src/core/storage/types';
import { handleApiRequest } from './api';
import { enforceDailyDeadlines } from './daily-chess';
import { handleLegalRoute } from './legal';
import { MatchmakingQueue } from './matchmaking-queue';

export { MatchRoom } from './match-room';
export { MatchmakingQueue };

declare global {
  interface Env {
    MATCHMAKING_QUEUE: DurableObjectNamespace<MatchmakingQueue>;
    AI?: {
      run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
    };
  }
}

const RETENTION_MONTHS_MS = 18 * 30 * 24 * 60 * 60 * 1000; // ~18 months

const LEGAL_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'self'; frame-ancestors 'none'";

interface RouteMeta {
  locale: Locale;
  title: string;
  description: string;
  canonicalPath: string;
  enPath: string;
  esPath: string;
  ogType: 'website';
  noindex?: boolean;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveCanonicalOrigin(request: Request, env: Env): string {
  const configured = env.APP_ORIGIN?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall back to request origin below
    }
  }
  return new URL(request.url).origin;
}

function buildAppCsp(request: Request, env: Env): string {
  const wsOrigins = new Set<string>();
  const addWsOrigin = (rawUrl: string | undefined) => {
    if (!rawUrl) return;
    try {
      const parsed = new URL(rawUrl);
      const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      wsOrigins.add(`${wsProtocol}//${parsed.host}`);
    } catch {
      // Ignore malformed origin
    }
  };

  addWsOrigin(request.url);
  addWsOrigin(env.APP_ORIGIN);
  const wsClause = wsOrigins.size > 0 ? Array.from(wsOrigins).join(' ') : 'wss:';

  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ${wsClause} https://accounts.google.com/gsi/ https://lichess.org https://explorer.lichess.ovh https://tablebase.lichess.ovh; frame-src https://accounts.google.com/gsi/; worker-src 'self' blob:; manifest-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'`;
}

function withSecurityHeaders(
  response: Response,
  request: Request,
  env: Env,
  options: { strictCsp?: boolean; noindexApi?: boolean } = {},
): Response {
  // Never wrap WebSocket 101 Switching Protocols responses
  if (response.status === 101 || response.webSocket) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  );
  headers.set(
    'Content-Security-Policy',
    options.strictCsp ? LEGAL_CSP : buildAppCsp(request, env),
  );

  if (options.noindexApi) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  if (new URL(request.url).protocol === 'https:') {
    headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function matchSpaRoute(rawPath: string): RouteMeta | null {
  const trimmed =
    rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;

  const isEs = trimmed === '/es' || trimmed.startsWith('/es/');
  const locale: Locale = isEs ? 'es' : 'en';
  const subPath = isEs ? trimmed.slice(3) || '/' : trimmed;

  if (subPath === '/' || subPath === '/index.html') {
    return locale === 'es'
      ? {
          locale: 'es',
          title: 'ELOQUEST: Academia de ajedrez offline y entrenador Stockfish 19',
          description:
            'Domina el ajedrez sin conexión con Stockfish 19 en WebAssembly, repetición espaciada SM-2, diagnóstico adaptativo Glicko-2, Puzzle Rush y partidas PvP en vivo.',
          canonicalPath: '/es/',
          enPath: '/',
          esPath: '/es/',
          ogType: 'website',
        }
      : {
          locale: 'en',
          title: 'ELOQUEST: Offline-First Chess Academy & Stockfish 19 Coach',
          description:
            'Master chess offline with Stockfish 19 WebAssembly coaching, SM-2 spaced repetition tactics, adaptive Glicko-2 placement, Puzzle Rush, and live online multiplayer.',
          canonicalPath: '/',
          enPath: '/',
          esPath: '/es/',
          ogType: 'website',
        };
  }

  if (subPath === '/learn') {
    return locale === 'es'
      ? {
          locale: 'es',
          title: 'Academia y ejercicios tácticos · ELOQUEST',
          description:
            'Entrena 6 módulos de maestría, 4 metodologías de ajedrez y repasos espaciados SM-2 sin conexión.',
          canonicalPath: '/es/learn',
          enPath: '/learn',
          esPath: '/es/learn',
          ogType: 'website',
        }
      : {
          locale: 'en',
          title: 'Chess Academy & Tactical Drills · ELOQUEST',
          description:
            'Train across 6 mastery modules, 4 proven chess methodologies, and SM-2 spaced repetition drills offline.',
          canonicalPath: '/learn',
          enPath: '/learn',
          esPath: '/es/learn',
          ogType: 'website',
        };
  }

  if (subPath === '/arena') {
    return locale === 'es'
      ? {
          locale: 'es',
          title: 'Arena Stockfish 19, PvP en vivo y laboratorio · ELOQUEST',
          description:
            'Juega contra Stockfish 19 (700 a 2400 Elo), reta amigos en salas PvP en tiempo real, juega Puzzle Rush y analiza partidas con MultiPV.',
          canonicalPath: '/es/arena',
          enPath: '/arena',
          esPath: '/es/arena',
          ogType: 'website',
        }
      : {
          locale: 'en',
          title: 'Stockfish 19 Arena, Live PvP & Analysis Lab · ELOQUEST',
          description:
            'Play Stockfish 19 bots (700 to 2400 Elo), challenge friends in live PvP rooms, run Puzzle Rush, and review games with MultiPV analysis.',
          canonicalPath: '/arena',
          enPath: '/arena',
          esPath: '/es/arena',
          ogType: 'website',
        };
  }

  if (subPath === '/profile') {
    return locale === 'es'
      ? {
          locale: 'es',
          title: 'Puntuación, analítica y perfil · ELOQUEST',
          description:
            'Sigue tu evolución de Elo, precisión por partida, radar de habilidades, historial PGN y respaldo local o en la nube.',
          canonicalPath: '/es/profile',
          enPath: '/profile',
          esPath: '/es/profile',
          ogType: 'website',
        }
      : {
          locale: 'en',
          title: 'Score, Analytics & Player Profile · ELOQUEST',
          description:
            'Track Elo progression, move accuracy, skill radar, PGN match history, and local or optional cloud backups.',
          canonicalPath: '/profile',
          enPath: '/profile',
          esPath: '/es/profile',
          ogType: 'website',
        };
  }

  const playMatch = /^\/play\/([A-Za-z0-9]{4,10})$/.exec(subPath);
  if (playMatch) {
    const roomCode = playMatch[1].toUpperCase();
    return locale === 'es'
      ? {
          locale: 'es',
          title: `Únete a una partida de ajedrez en vivo en ELOQUEST · Sala ${roomCode}`,
          description: `Entra al tablero en tiempo real en la sala ${roomCode} con reloj sincronizado, validación FIDE en el borde y análisis posterior con Stockfish 19.`,
          canonicalPath: `/es/play/${roomCode}`,
          enPath: `/play/${roomCode}`,
          esPath: `/es/play/${roomCode}`,
          ogType: 'website',
          noindex: true,
        }
      : {
          locale: 'en',
          title: `Join a live ELOQUEST chess match · Room ${roomCode}`,
          description: `Join live chess room ${roomCode} with synchronized clocks, server-validated FIDE rules, and post-game Stockfish 19 review.`,
          canonicalPath: `/play/${roomCode}`,
          enPath: `/play/${roomCode}`,
          esPath: `/es/play/${roomCode}`,
          ogType: 'website',
          noindex: true,
        };
  }

  return null;
}

function buildJsonLd(origin: string, meta: RouteMeta): string {
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'ELOQUEST',
        inLanguage: ['en', 'es'],
      },
      {
        '@type': 'WebApplication',
        '@id': `${origin}/#webapp`,
        name: 'ELOQUEST',
        url: canonicalUrl,
        description: meta.description,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any (Web / PWA)',
        isAccessibleForFree: true,
        inLanguage: ['en', 'es'],
        image: `${origin}/og-card.png`,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
    ],
  };

  return JSON.stringify(graph).replace(/</g, '\\u003c');
}

function buildInjectedHeadHtml(origin: string, meta: RouteMeta): string {
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const enUrl = `${origin}${meta.enPath}`;
  const esUrl = `${origin}${meta.esPath}`;
  const ogImage = `${origin}/og-card.png`;
  const ogLocale = meta.locale === 'es' ? 'es_ES' : 'en_US';
  const ogAltLocale = meta.locale === 'es' ? 'en_US' : 'es_ES';
  const robotsTag = meta.noindex
    ? '<meta name="robots" content="noindex, nofollow" data-eq-seo="1" />'
    : '';
  const hreflangTags = meta.noindex
    ? ''
    : `
    <link rel="alternate" hreflang="en" href="${escapeAttr(enUrl)}" data-eq-seo="1" />
    <link rel="alternate" hreflang="es" href="${escapeAttr(esUrl)}" data-eq-seo="1" />
    <link rel="alternate" hreflang="x-default" href="${escapeAttr(enUrl)}" data-eq-seo="1" />`;

  return `${robotsTag}${hreflangTags}
    <meta property="og:type" content="${meta.ogType}" data-eq-seo="1" />
    <meta property="og:site_name" content="ELOQUEST" data-eq-seo="1" />
    <meta property="og:title" content="${escapeAttr(meta.title)}" data-eq-seo="1" />
    <meta property="og:description" content="${escapeAttr(meta.description)}" data-eq-seo="1" />
    <meta property="og:url" content="${escapeAttr(canonicalUrl)}" data-eq-seo="1" />
    <meta property="og:locale" content="${ogLocale}" data-eq-seo="1" />
    <meta property="og:locale:alternate" content="${ogAltLocale}" data-eq-seo="1" />
    <meta property="og:image" content="${escapeAttr(ogImage)}" data-eq-seo="1" />
    <meta property="og:image:width" content="1200" data-eq-seo="1" />
    <meta property="og:image:height" content="630" data-eq-seo="1" />
    <meta property="og:image:alt" content="${escapeAttr(meta.title)}" data-eq-seo="1" />
    <meta name="twitter:card" content="summary_large_image" data-eq-seo="1" />
    <meta name="twitter:title" content="${escapeAttr(meta.title)}" data-eq-seo="1" />
    <meta name="twitter:description" content="${escapeAttr(meta.description)}" data-eq-seo="1" />
    <meta name="twitter:image" content="${escapeAttr(ogImage)}" data-eq-seo="1" />
    <script type="application/ld+json" data-eq-seo="1">${buildJsonLd(origin, meta)}</script>`;
}

function renderNotFoundHtml(locale: Locale): string {
  const isEs = locale === 'es';
  const title = isEs ? 'Página no encontrada · ELOQUEST' : 'Page not found · ELOQUEST';
  const heading = isEs ? 'Página no encontrada' : 'Page not found';
  const body = isEs
    ? 'La ruta que buscabas no existe en ELOQUEST. Vuelve al inicio o abre directamente la academia o la arena.'
    : 'The route you requested does not exist on ELOQUEST. Return home or jump straight into the academy or arena.';
  const homeHref = isEs ? '/es/' : '/';
  const learnHref = isEs ? '/es/learn' : '/learn';
  const arenaHref = isEs ? '/es/arena' : '/arena';

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeAttr(title)}</title>
  <meta name="robots" content="noindex, nofollow" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f4f7f5;
      color: #1a2c24;
    }
    main {
      max-width: 520px;
      background: #ffffff;
      border: 1px solid #dbe4df;
      border-radius: 24px;
      padding: 32px;
      box-shadow: 0 12px 32px rgba(22, 41, 33, 0.08);
    }
    .code {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 999px;
      background: #e7efe9;
      color: #1f3b2f;
      font-weight: 700;
      font-size: 0.82rem;
      margin-bottom: 12px;
    }
    h1 { margin: 0 0 10px; font-size: 1.75rem; line-height: 1.2; color: #1f3b2f; }
    p { margin: 0 0 22px; color: #53675e; line-height: 1.6; }
    nav { display: flex; flex-wrap: wrap; gap: 10px; }
    a {
      display: inline-block;
      padding: 10px 16px;
      border-radius: 999px;
      text-decoration: none;
      font-weight: 700;
      font-size: 0.9rem;
    }
    a.primary { background: #365949; color: #f7faf8; }
    a.secondary { background: #e7efe9; color: #1f3b2f; }
    a:focus-visible { outline: 2px solid #f0927d; outline-offset: 2px; }
  </style>
</head>
<body>
  <main>
    <div class="code">HTTP 404</div>
    <h1>${escapeAttr(heading)}</h1>
    <p>${escapeAttr(body)}</p>
    <nav aria-label="${isEs ? 'Enlaces de recuperación' : 'Recovery links'}">
      <a class="primary" href="${homeHref}">${isEs ? 'Ir al inicio' : 'Go to home'}</a>
      <a class="secondary" href="${learnHref}">${isEs ? 'Academia' : 'Academy'}</a>
      <a class="secondary" href="${arenaHref}">${isEs ? 'Arena IA' : 'Arena'}</a>
    </nav>
  </main>
</body>
</html>`;
}

async function serveRewrittenSpa(
  request: Request,
  env: Env,
  meta: RouteMeta,
): Promise<Response> {
  const indexRequest = new Request(new URL('/index.html', request.url), {
    method: 'GET',
    headers: { Accept: 'text/html' },
  });
  const baseResponse = await env.ASSETS.fetch(indexRequest);
  if (!baseResponse.ok) {
    return baseResponse;
  }

  const origin = resolveCanonicalOrigin(request, env);
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const injectedHead = buildInjectedHeadHtml(origin, meta);

  const rewritten = new HTMLRewriter()
    .on('html', {
      element(el) {
        el.setAttribute('lang', meta.locale);
      },
    })
    .on('title', {
      element(el) {
        el.setInnerContent(meta.title);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', canonicalUrl);
      },
    })
    .on('[data-eq-seo]', {
      element(el) {
        el.remove();
      },
    })
    .on('head', {
      element(el) {
        el.append(injectedHead, { html: true });
      },
    })
    .transform(baseResponse);

  const headers = new Headers(rewritten.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  if (meta.noindex) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  const finalResponse = new Response(
    request.method === 'HEAD' ? null : rewritten.body,
    {
      status: 200,
      headers,
    },
  );
  return withSecurityHeaders(finalResponse, request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const normalizedPath =
      path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

    try {
      // 1. Standalone bilingual legal pages
      if (normalizedPath === '/privacy') {
        return withSecurityHeaders(handleLegalRoute(request, env, 'privacy'), request, env, {
          strictCsp: true,
        });
      }
      if (normalizedPath === '/terms') {
        return withSecurityHeaders(handleLegalRoute(request, env, 'terms'), request, env, {
          strictCsp: true,
        });
      }
      if (normalizedPath === '/es/privacy') {
        return withSecurityHeaders(
          handleLegalRoute(request, env, 'privacy', 'es'),
          request,
          env,
          { strictCsp: true },
        );
      }
      if (normalizedPath === '/es/terms') {
        return withSecurityHeaders(
          handleLegalRoute(request, env, 'terms', 'es'),
          request,
          env,
          { strictCsp: true },
        );
      }

      // 2. Cloud API & Durable Object WebSockets (strictly noindex)
      if (path.startsWith('/api/')) {
        const apiResponse = await handleApiRequest(request, env);
        return withSecurityHeaders(apiResponse, request, env, { noindexApi: true });
      }

      // 3. Known SPA routes with edge HTMLRewriter SEO & live room unfurling
      if (request.method === 'GET' || request.method === 'HEAD') {
        const spaMeta = matchSpaRoute(path);
        if (spaMeta) {
          return await serveRewrittenSpa(request, env, spaMeta);
        }
      }

      // 4. Static assets fallthrough (returns genuine HTTP 404 when no static file exists)
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) {
        return withSecurityHeaders(assetResponse, request, env);
      }

      // 5. Genuine styled HTTP 404 for unknown non-asset paths (eliminates SPA Soft-404s)
      const isEsPath = normalizedPath === '/es' || normalizedPath.startsWith('/es/');
      const notFoundResponse = new Response(
        request.method === 'HEAD' ? null : renderNotFoundHtml(isEsPath ? 'es' : 'en'),
        {
          status: 404,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        },
      );
      return withSecurityHeaders(notFoundResponse, request, env, { strictCsp: true });
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'worker_unhandled_error',
          path,
          method: request.method,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return withSecurityHeaders(
        Response.json(
          { error: 'Cloud service temporarily unavailable. Offline mode remains active.' },
          { status: 503 },
        ),
        request,
        env,
        { noindexApi: path.startsWith('/api/') },
      );
    }
  },

  /**
   * Cron Triggers:
   * - Hourly (`0 * * * *`): enforces overdue Daily Correspondence Chess move deadlines in D1.
   * - Weekly (`0 3 * * SUN`): automatically prunes cloud accounts, auth identities & match summaries
   *   inactive for > 18 months to honor our strict data-minimization Privacy Policy.
   */
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    if (controller.cron === '0 * * * *') {
      try {
        const timedOutGames = await enforceDailyDeadlines(env.DB);
        console.log(
          JSON.stringify({
            message: 'hourly_daily_deadlines_complete',
            cron: controller.cron,
            timedOutGames,
          }),
        );
      } catch (err) {
        console.error(
          JSON.stringify({
            message: 'hourly_daily_deadlines_failed',
            cron: controller.cron,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    const nowMs = Date.now();
    const cutoffMs = nowMs - RETENTION_MONTHS_MS;
    const aiQuotaCutoffDay = new Date(nowMs - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    try {
      const [
        deletedIdentities,
        deletedPlayers,
        deletedMatches,
        deletedDailyGames,
        deletedAiUsage,
      ] = await env.DB.batch([
        env.DB.prepare(
          'DELETE FROM auth_identities WHERE player_id IN (SELECT id FROM players WHERE last_active_at < ?)',
        ).bind(cutoffMs),
        env.DB.prepare('DELETE FROM players WHERE last_active_at < ?').bind(cutoffMs),
        env.DB.prepare('DELETE FROM pvp_matches WHERE played_at < ?').bind(cutoffMs),
        env.DB.prepare(
          "DELETE FROM daily_games WHERE status = 'finished' AND updated_at < ?",
        ).bind(cutoffMs),
        env.DB.prepare('DELETE FROM ai_daily_usage WHERE day_utc < ?').bind(aiQuotaCutoffDay),
      ]);

      console.log(
        JSON.stringify({
          message: 'weekly_retention_prune_complete',
          cron: controller.cron,
          cutoffMs,
          identitiesDeleted: deletedIdentities.meta.changes ?? 0,
          playersDeleted: deletedPlayers.meta.changes ?? 0,
          matchesDeleted: deletedMatches.meta.changes ?? 0,
          dailyGamesDeleted: deletedDailyGames.meta.changes ?? 0,
          aiUsageDeleted: deletedAiUsage.meta.changes ?? 0,
        }),
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'weekly_retention_prune_failed',
          cron: controller.cron,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  },
} satisfies ExportedHandler<Env>;
