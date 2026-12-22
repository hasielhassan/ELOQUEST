# ELOQUEST Deployment Guide

## Recommended Platform: Cloudflare Workers + Static Assets + D1 + Durable Objects (`eloquest.hasielhassan.com`)

ELOQUEST is engineered as **offline-first with optional cloud capabilities**:
- **Offline / Static Fallback** works 100% client-side with Stockfish 19 WASM, self-hosted fonts, local storage, and JSON backups.
- **Full-Stack Cloudflare Workers Free Tier** unlocks:
  - **Optional Google Sign-In** (zero-PII `openid` scope only — stores only `HMAC-SHA256(pepper, 'google:' + sub)`, chosen display name, and a unique `#XXXX` badge).
  - **Hybrid Leaderboards** in **Cloudflare D1** (Weekly Academy League with validated check-ins + Server-Verified Online PvP Elo).
  - **Real-Time Invite Multiplayer** via **Cloudflare Durable Objects (`MatchRoom`)** with WebSocket Hibernation, server-authoritative `chess.js` move validation, Fischer clocks, IP privacy, and verified rated games.
  - **Standalone `/privacy` & `/terms` HTML endpoints** (crawler-readable for Google OAuth verification) + weekly 18-month retention cleanup Cron Trigger.

---

## Step-by-Step Production Setup (Cloudflare Workers Free Tier)

### 1. Create the D1 Database & Apply Schema
```bash
npx wrangler login
npx wrangler d1 create eloquest-db
```
Copy the returned `database_id` into [`wrangler.jsonc`](./wrangler.jsonc) under `d1_databases[0].database_id`, then apply the migration:
```bash
npm run db:migrate:remote
```

### 2. Configure Google OAuth 2.0 (Optional Sign-In)
1. Go to **Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID (Web application)**.
2. Add **Authorized JavaScript origins**:
   - `https://eloquest.hasielhassan.com`
   - `http://localhost:8787` (optional for local dev)
3. Add **Authorized redirect URIs**:
   - `https://eloquest.hasielhassan.com/api/auth/google/callback`
   - `http://localhost:8787/api/auth/google/callback` (optional for local dev)
4. On the **OAuth consent screen**, set:
   - **Application home page**: `https://eloquest.hasielhassan.com`
   - **Privacy policy link**: `https://eloquest.hasielhassan.com/privacy`
   - **Terms of service link**: `https://eloquest.hasielhassan.com/terms`
   - **Scopes**: Only `openid` (no sensitive scopes required!).

### 3. Set Cloudflare Worker Secrets
Generate two 32-byte random secrets (`openssl rand -hex 32`) and upload all 4 secrets via Wrangler (never commit secrets to git):
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put IDENTITY_PEPPER
```

### 4. Build & Deploy to Cloudflare Workers
```bash
npm run deploy:worker
```
Then attach your custom domain `eloquest.hasielhassan.com` in **Cloudflare Dashboard → Workers & Pages → `eloquest` → Settings → Domains & Routes**.

---

## Local Full-Stack Development (Frontend + Local D1 + Local Durable Objects)

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your local secrets:
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Apply D1 migrations locally:
   ```bash
   npm run db:migrate:local
   ```
3. Build the SPA (or run Vite in parallel with `npm run dev`) and start Wrangler:
   ```bash
   npm run build
   npm run dev:worker
   ```
   Open `http://localhost:8787` (or run `npm run dev` on `http://localhost:5173`, which automatically proxies `/api/*`, `/privacy`, and `/terms` — including WebSockets — to `http://127.0.0.1:8787`).

---

## Verification & Utility Commands

```bash
npm test                 # Run Vitest unit suite (ChessRules, UCI, CAT, Worker crypto, check-in validation, legal)
npm run lint             # Run Oxlint
npm run cf:types         # Regenerate Cloudflare binding types (worker-configuration.d.ts)
npm run typecheck:worker # Strict TypeScript check on Worker & MatchRoom Durable Object
npm run build            # Build root-domain PWA into dist/
npm run build:gh-subpath # Build static offline-only subpath PWA (GitHub Pages fallback)
```
