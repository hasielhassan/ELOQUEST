/**
 * ELOQUEST Cloudflare Worker Entrypoint.
 * Serves /api/*, /privacy, /terms, Durable Object MatchRooms, weekly retention cleanup cron,
 * and falls through to Workers Static Assets (PWA SPA).
 */

import { handleApiRequest } from './api';
import { handleLegalRoute } from './legal';

export { MatchRoom } from './match-room';

const RETENTION_MONTHS_MS = 18 * 30 * 24 * 60 * 60 * 1000; // ~18 months

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/privacy') {
        return handleLegalRoute(request, env, 'privacy');
      }
      if (path === '/terms') {
        return handleLegalRoute(request, env, 'terms');
      }
      if (path.startsWith('/api/')) {
        return await handleApiRequest(request, env);
      }

      // Fall back to Workers Static Assets (SPA + PWA precache)
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'worker_unhandled_error',
          path,
          method: request.method,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return Response.json(
        { error: 'Cloud service temporarily unavailable. Offline mode remains active.' },
        { status: 503 },
      );
    }
  },

  /**
   * Weekly Cron Trigger (Sunday 03:00 UTC):
   * Automatically prunes cloud accounts & match summaries inactive for > 18 months
   * to honor our strict data-minimization Privacy Policy.
   */
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const cutoffMs = Date.now() - RETENTION_MONTHS_MS;
    try {
      const deletedPlayers = await env.DB.prepare(
        'DELETE FROM players WHERE last_active_at < ?',
      )
        .bind(cutoffMs)
        .run();

      const deletedMatches = await env.DB.prepare(
        'DELETE FROM pvp_matches WHERE played_at < ?',
      )
        .bind(cutoffMs)
        .run();

      console.log(
        JSON.stringify({
          message: 'weekly_retention_prune_complete',
          cutoffMs,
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
