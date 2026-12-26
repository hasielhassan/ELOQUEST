# AGENTS.md: ELOQUEST

ELOQUEST is a free, open-source (`GPL-3.0-only`), local-first chess platform designed to run in the browser with zero to near-zero infrastructure cost. Players learn through personalized paths (adaptive placement, structured mastery modules, and spaced-repetition drills), practice against local Stockfish 19 WebAssembly bots or human opponents, and explore tactics and game patterns in an interactive analysis lab. All core features work fully client-side without an account, while optional Cloudflare serverless services add lightweight cloud sync, leaderboards, and real-time multiplayer within free or low-cost tiers.

Concise engineering map for coding agents. Keep this file short and factual.

## Stack & Commands

- **Frontend:** React 19, TypeScript 7, Vite 8, `vite-plugin-pwa`, `chess.js`, `lucide-react`, Stockfish 19 WASM (`public/engine/`).
- **Backend:** Cloudflare Workers (`worker/index.ts`), D1 SQLite (`eloquest-db`, `migrations/`), Durable Objects (`MatchRoom`), Google Identity Services OAuth (JWKS RS256).
- **Runtime:** Node.js `>=22`, License: `GPL-3.0-only`, Production URL: `https://eloquest.hasielhassan.com`.

Run these before finishing any code change (matches `.github/workflows/ci.yml` `verify` job):

```bash
npm test                  # Vitest unit tests (src/core/__tests__/)
npm run lint              # oxlint
npm run typecheck:worker  # tsc -p tsconfig.worker.json --noEmit
npm run build             # tsc -b && vite build (checks app TS + PWA build)
```

Local dev & ops:
- `npm run dev`: offline-first frontend only (Vite).
- `npm run dev:worker`: full-stack Worker + D1 + Durable Objects (requires `.dev.vars` from `.dev.vars.example` and `npm run db:migrate:local`).
- `npm run deploy:worker`: builds and deploys to Cloudflare (only when requested).

## Repository Map

- `src/App.tsx`: root app shell; `React.lazy` splits all 5 surfaces; mounts global `PwaInstallBanner` and accessible `ToastStack`.
- `src/state/AppContext.tsx`: global state, History API router (`/`, `/learn`, `/arena`, `/profile`, `/play/:code`, `/es/*`) + `#/` redirect shim, `appTheme` (`light | dark | system`) + `resolvedTheme`, deferred Stockfish init (`ensureEngineReady`), and `online` cloud session recovery.
- `src/surfaces/`: `OnboardingSurface`, `HomeSurface`, `LearnSurface`, `ArenaSurface`, `ProfileSurface`.
- `src/components/`: `ChessBoard` (pointer drag + roving-tabindex keyboard/ARIA), `EvalBar`, `PlayerStrip` (shared AI + online), `MoveHistoryPanel`, `NavigationShell`, `PwaInstallBanner`, `OnlineArenaPanel`, `CloudIdentityCard`, `GoogleSignInModal`, `LegalModal`, `EloChart`, `RadarChart`.
- `src/design-system/`: `tokens.css`, `base.css`, `components.css`, `layout.css`, `components/{Modal,ProgressRing}.tsx`.
- `src/core/`: `chess/` (rules, `pieces.ts`), `engine/StockfishService.ts`, `pwa/PwaManager.ts`, `cloud/` (`OnlineMatchClient.ts`, API client), `audio/SoundEngine.ts`, `i18n/translations.ts`, `legal/legalContent.ts`, `storage/` (`Persistence.ts`, `types.ts`), `training/`, `__tests__/`.
- `src/data/`: static curricula (`roadmap.ts`, `methodologies.ts`, `puzzles.ts`, `diagnostic.ts`, `league.ts`).
- `worker/`: `index.ts` (API dispatch, `HTMLRewriter` per-route/locale SEO & `/play/:code` invite meta, genuine HTTP 404s, dynamic `wss://` CSP), `api.ts`, `match-room.ts` (DO), `legal.ts` (`/privacy`, `/terms`, `/es/*`), `oauth.ts`, `jwks.ts`, `crypto.ts`, `validation.ts`.
- `public/`: `_headers`, `robots.txt`, `sitemap.xml`, `llms.txt`, `og-card.png`, `favicon.ico`, `icons/`, `screenshots/`, `engine/`.

## Hard Invariants & Gotchas

### UI, Contrast & Accessibility
- **Semantic tokens only:** Never hardcode `--eq-forest-700`, `--eq-gold-600`, or light tints (`--eq-*-100`) on text/cards; they break Dark Mode WCAG AA. Use `--text-accent`, `--text-gold`, `--text-coral`, `--text-danger`, `--text-warning`, and `--bg-*-subtle` from `src/design-system/tokens.css`.
- **Coral CTA contrast:** `#f0927d` fills (`.eq-btn--coral`, `.eq-pill--active`, `.eq-icon-circle--active`) must pair with `--text-on-coral` (`#1a2c24`, 6.3:1), never white.
- **Typography:** `src/main.tsx` loads Latin + Latin-Ext Fontsource weights up to `700` only. Do not use `fontWeight: 800`.
- **Mobile & Touch:** Keep `>=44px` hit targets on `@media (pointer: coarse)`, `font-size: 16px` on mobile inputs (prevents iOS Safari auto-zoom), `dvh` instead of `vh`, `env(safe-area-inset-*)`, and `prefers-reduced-motion` guards.
- **Dialogs & Confirmations:** Use `Modal.tsx` (owns focus trap, `aria-labelledby`, scroll lock). Destructive confirms put **Cancel** on the left and a specific red verb on the right (never `"Yes, ..."`).

### Chess & PWA Invariants
- **`PIECE_UNICODE` keys** in `src/core/chess/pieces.ts` are lowercase (`p, n, b, r, q, k`). Always use shared `PlayerStrip.tsx` for player/opponent bars.
- **`ChessBoard.tsx` drag physics:** Keep `startX/startY` separate from current pointer `x/y` (60–120 Hz touch drags fail if delta is measured per frame), guard `!e.isPrimary`, and reset selection/promo state on `fen` change.
- **Root `PwaInstallBanner`:** Must stay mounted in `src/App.tsx` (not `HomeSurface`) because it owns `<Modal open={installGuideOpen}>` used by Topbar and Profile Install buttons.
- **Deferred Stockfish:** Do not call `stockfishService.init()` during onboarding; boot via `ensureEngineReady()` after onboarding or when entering Arena/Learn. `StockfishService` resets `initPromise` on error/timeout for retries.
- **Precache budget:** Do not set `includeManifestIcons: true` or add `*.png`/`*.webp`/`screenshots/*` to `workbox.globPatterns` in `vite.config.ts` (avoids duplicate entries and precache bloat). Use `.webp` in `src/assets/` with explicit `width`/`height`. Never set `immutable` on unhashed `/engine/*` in `public/_headers`.

### Routing, SEO & Worker Edge
- **Clean URLs:** Adding/changing a public route requires updating `src/state/AppContext.tsx`, `wrangler.jsonc` (`assets.run_worker_first`), `worker/index.ts` (meta table), `vite.config.ts` (`navigateFallbackDenylist`), and `public/sitemap.xml`.
- **No soft-404s:** Keep `assets.not_found_handling: "none"` in `wrangler.jsonc` so `worker/index.ts` returns real HTTP 404s for unknown paths.
- **No hardcoded domain in CSP:** `worker/index.ts` derives `ws://`/`wss://` from `APP_ORIGIN`/request, and `public/_headers` uses `wss:`. Keep self-hosting working cleanly.
- **Legal caching & headers:** Keep `Vary: Accept-Language` on header-negotiated `/privacy` & `/terms` (`worker/legal.ts`) and `X-Robots-Tag: noindex, nofollow` on `/api/*`.

### i18n, Copy & Git Workflow
- **i18n:** Put UI strings and `aria-label`s in `src/core/i18n/translations.ts` (`t`/`tf`), not inline `es ? ... : ...` ternaries. Keep EN and ES at parity.
- **Writing style:** Sentence-case headings, active voice, no em dashes (`—`), expand acronyms on first use in docs, descriptive link text.
- **Git & CI:** `main` is protected by `Protect main` ruleset (requires PR + green `verify` CI). `npm audit --omit=dev --audit-level=high` must pass (known `minimatch` Dependabot warnings are dev-only via `vite-plugin-pwa`/`workbox-build`).
