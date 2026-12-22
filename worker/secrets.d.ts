/**
 * Secret declarations set via `wrangler secret put` in production or `.dev.vars` locally.
 * Kept separate from Wrangler-generated `worker-configuration.d.ts` so `npm run cf:types` never overwrites them.
 */
interface Env {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  IDENTITY_PEPPER?: string;
}
