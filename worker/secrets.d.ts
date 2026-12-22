/**
 * Optional Worker secrets / variables (set via `wrangler secret put` or Cloudflare Dashboard).
 * Notice: NO `GOOGLE_CLIENT_SECRET` is required — Google GIS ID tokens are verified server-side
 * against Google's public JWKS using only the public `GOOGLE_CLIENT_ID`.
 */
interface Env {
  GOOGLE_CLIENT_ID?: string;
  SESSION_SECRET?: string;
  IDENTITY_PEPPER?: string;
}
