/**
 * ELOQUEST Cloudflare Worker Entrypoint.
 * Serves /api/*, /privacy, /terms, Durable Object MatchRooms, weekly retention cleanup cron,
 * and falls through to Workers Static Assets (PWA SPA).
 */

import { handleApiRequest } from './api';
import { handleLegalRoute } from './legal';

export { MatchRoom } from './match-room';

const RETENTION_MONTHS_MS = 18 * 30 * 24 * 60 * 60 * 1000; // ~18 months

const APP_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' wss://eloquest.hasielhassan.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; worker-src 'self' blob:; manifest-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'";

const LEGAL_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'self'; frame-ancestors 'none'";

function withSecurityHeaders(
  response: Response,
  request: Request,
  strictLegalCsp = false,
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
  headers.set('Content-Security-Policy', strictLegalCsp ? LEGAL_CSP : APP_CSP);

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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/privacy') {
        return withSecurityHeaders(
          handleLegalRoute(request, env, 'privacy'),
          request,
          true,
        );
      }
      if (path === '/terms') {
        return withSecurityHeaders(
          handleLegalRoute(request, env, 'terms'),
          request,
          true,
        );
      }
      if (path.startsWith('/api/')) {
        const apiResponse = await handleApiRequest(request, env);
        return withSecurityHeaders(apiResponse, request, false);
      }

      // Fall back to Workers Static Assets (SPA + PWA precache)
      const assetResponse = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetResponse, request, false);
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
        false,
      );
    }
  },

  /**
   * Weekly Cron Trigger (Sunday 03:00 UTC):
   * Automatically prunes cloud accounts, auth identities & match summaries inactive for > 18 months
   * to honor our strict data-minimization Privacy Policy.
   */
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const cutoffMs = Date.now() - RETENTION_MONTHS_MS;
    try {
      const [deletedIdentities, deletedPlayers, deletedMatches] = await env.DB.batch([
        env.DB.prepare(
          'DELETE FROM auth_identities WHERE player_id IN (SELECT id FROM players WHERE last_active_at < ?)',
        ).bind(cutoffMs),
        env.DB.prepare('DELETE FROM players WHERE last_active_at < ?').bind(cutoffMs),
        env.DB.prepare('DELETE FROM pvp_matches WHERE played_at < ?').bind(cutoffMs),
      ]);

      console.log(
        JSON.stringify({
          message: 'weekly_retention_prune_complete',
          cutoffMs,
          identitiesDeleted: deletedIdentities.meta.changes ?? 0,
          playersDeleted: deletedPlayers.meta.changes ?? 0,
          matchesDeleted: deletedMatches.meta.changes ?? 0,
        }),
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'weekly_retention_prune_failed',
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  },
} satisfies ExportedHandler<Env>;
