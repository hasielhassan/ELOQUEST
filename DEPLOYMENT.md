# ELOQUEST deployment guide

Deploy ELOQUEST on Cloudflare Workers with Static Assets, Cloudflare D1, and Durable Objects to unlock cloud leaderboards and live multiplayer while keeping offline play intact.

## Platform architecture

ELOQUEST runs offline-first in the browser and layers optional edge features on the Cloudflare Workers Free Tier.

- **Offline static bundle**: Runs 100% client-side with Stockfish 19 WebAssembly (WASM), self-hosted fonts, browser `localStorage`, and JSON backups.
- **Optional Google Sign-In**: Uses the zero personally identifiable information (PII) `openid` scope and stores only a keyed Hash-based Message Authentication Code with SHA-256 (HMAC-SHA256) subject hash (`HMAC-SHA256(pepper, 'google:' + sub)`), chosen display name, and unique `#4829` badge.
- **Hybrid leaderboards on Cloudflare D1**: Powers the Weekly Academy League with validated check-ins and server-verified online player-versus-player (PvP) Elo rankings.
- **Real-time invite multiplayer on Durable Objects**: Hosts `MatchRoom` sessions over WebSocket Hibernation with server-authoritative `chess.js` move validation, Fischer clocks, and Internet Protocol (IP) privacy.
- **Clean routes and edge metadata**: Serves crawler-readable `/privacy` and `/terms` HTML endpoints (plus `/es/privacy` and `/es/terms`), clean `/play/482910` invite links with dynamic `HTMLRewriter` Open Graph previews, and a weekly 18-month inactivity cleanup Cron Trigger.
- **Dynamic WebSocket security headers**: Derives the WebSocket Secure (`wss://`) Content Security Policy (CSP) origin dynamically from `vars.APP_ORIGIN` inside `worker/index.ts`, eliminating hardcoded domain lock-in for self-hosters.

## Production setup on Cloudflare Workers

Complete these steps in order to deploy ELOQUEST to your own domain on Cloudflare Workers.

### 1. Configure your domain and variables

Open the [Wrangler configuration file](./wrangler.jsonc) and update these fields for your deployment:

- `routes[0].pattern`: Set your production hostname (for example, `chess.example.com`).
- `vars.APP_ORIGIN`: Set your full HTTPS origin (for example, `https://chess.example.com`). The Worker derives its `wss://` CSP directive from this value.
- `vars.PRIVACY_CONTACT_EMAIL`: Set your privacy and security contact address.

### 2. Create the D1 database and apply migrations

Authenticate Wrangler with your Cloudflare account and provision the D1 database.

```bash
npx wrangler login
npx wrangler d1 create eloquest-db
```

Paste the returned `database_id` into `d1_databases[0].database_id` inside the [Wrangler configuration file](./wrangler.jsonc). Then apply all Structured Query Language (SQL) migrations (`0001_initial.sql` and `0002_session_version.sql`) to production.

```bash
npm run db:migrate:remote
```

### 3. Configure Google Sign-In (optional)

You need only a public `GOOGLE_CLIENT_ID` because the Worker verifies ID tokens against Google's public JSON Web Key Set (JWKS) without a client secret.

1. Open **Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID (Web application)**.
2. Add these **Authorized JavaScript origins** (no redirect URIs or `GOOGLE_CLIENT_SECRET` required):
   - `https://chess.example.com` (your production `APP_ORIGIN`)
   - `http://localhost:5173` (optional for local Vite development)
   - `http://localhost:8787` (optional for local Wrangler development)
3. Set your public `GOOGLE_CLIENT_ID` under `vars` in the [Wrangler configuration file](./wrangler.jsonc).
4. Configure the **OAuth consent screen** URLs using your production origin:
   - **Application home page**: `https://chess.example.com`
   - **Privacy policy link**: `https://chess.example.com/privacy`
   - **Terms of service link**: `https://chess.example.com/terms`

### 4. Set Cloudflare Worker secrets

Generate two 32-byte random hex strings with `openssl rand -hex 32` for session cookie signing and one-way identity hashing. Store them as encrypted Worker secrets rather than plain `vars`.

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put IDENTITY_PEPPER
```

### 5. Build and deploy

Run the build and deployment script to publish the Progressive Web App (PWA) bundle, Worker Application Programming Interface (API), and `MatchRoom` Durable Object.

```bash
npm run deploy:worker
```

Attach your custom domain in **Cloudflare Dashboard → Workers & Pages → `eloquest` → Settings → Domains & Routes**. Verify that `/`, `/play/482910`, `/privacy`, and `/terms` resolve cleanly over HTTPS.

## Local full-stack development

Run the frontend alongside local Cloudflare D1 and Durable Objects to test authentication, leaderboards, and live multiplayer before deploying.

1. Copy the [local environment template](./.dev.vars.example) to `.dev.vars` and fill in your local overrides and development secrets.

```bash
cp .dev.vars.example .dev.vars
```

2. Apply D1 SQL migrations to your local Wrangler database.

```bash
npm run db:migrate:local
```

3. Build the Single-Page Application (SPA) bundle and start the local Cloudflare Worker runtime.

```bash
npm run build
npm run dev:worker
```

Open `http://localhost:8787` to test the production bundle directly. To use hot module replacement, run `npm run dev` on `http://localhost:5173`, which proxies `/api/*`, `/privacy`, `/terms`, and WebSockets to `http://127.0.0.1:8787`.

## Verification commands

Run these checks before opening a pull request or deploying a release.

```bash
npm test
npm run lint
npm run cf:types
npm run typecheck:worker
npm run build
```

Each command validates a distinct layer: Vitest runs core chess and Worker crypto unit tests, Oxlint checks code hygiene, `cf:types` refreshes Worker binding types, `typecheck:worker` validates `worker/`, and `build` compiles the production PWA into `dist/`.
