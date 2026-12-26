/**
 * Encrypted Worker secrets set via `wrangler secret put` or Cloudflare Dashboard.
 * `GOOGLE_CLIENT_ID` is public and lives in `wrangler.jsonc` `vars` (auto-typed in `worker-configuration.d.ts`).
 */
interface Env {
  SESSION_SECRET?: string;
  IDENTITY_PEPPER?: string;
}
