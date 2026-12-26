<div align="center">
  <img src="src/assets/brand-icon.png" alt="ELOQUEST knight crest icon" width="84" height="84" />
  <h1>ELOQUEST</h1>
  <p><strong>Offline-first chess academy and arena powered by Stockfish 19 WebAssembly, spaced repetition, and Cloudflare Workers.</strong></p>
  <p>
    <a href="https://eloquest.hasielhassan.com"><strong>Open live app →</strong></a>
  </p>
  <p>
    <a href="https://github.com/hasielhassan/ELOQUEST/actions/workflows/ci.yml"><img src="https://github.com/hasielhassan/ELOQUEST/actions/workflows/ci.yml/badge.svg" alt="Continuous Integration status" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-365949" alt="GNU GPL-3.0 license" /></a>
    <img src="https://img.shields.io/badge/engine-Stockfish%2019%20WASM-1f3a2e" alt="Stockfish 19 WebAssembly engine" />
    <img src="https://img.shields.io/badge/edge-Cloudflare%20Workers-f38020" alt="Cloudflare Workers edge runtime" />
    <a href="https://eloquest.hasielhassan.com"><img src="https://img.shields.io/badge/live-eloquest.hasielhassan.com-f0927d" alt="Live ELOQUEST web app" /></a>
  </p>
</div>

ELOQUEST is an offline-first Progressive Web App (PWA) for chess training, engine analysis, and real-time matches. You can train offline with Stockfish 19 WebAssembly (WASM) in your browser, or connect to Cloudflare Workers for privacy-first leaderboards and live invite rooms.

## App preview

ELOQUEST adapts from a desktop analysis workstation to an installable mobile PWA with touch-first board controls.

<table>
  <tr>
    <td width="68%" align="center">
      <img src="docs/screenshots/desktop-arena.png" alt="ELOQUEST desktop arena showing the interactive chessboard, Stockfish 19 evaluation bar, and move history" />
      <br />
      <sub>Desktop arena and Stockfish 19 analysis workspace</sub>
    </td>
    <td width="32%" align="center">
      <img src="docs/screenshots/mobile-pwa.png" alt="ELOQUEST mobile Progressive Web App layout with bottom navigation and touch chessboard" />
      <br />
      <sub>Installable mobile PWA view</sub>
    </td>
  </tr>
</table>

## Offline vs. optional cloud

Core training, puzzles, and engine play run locally in your browser without an account. Cloud features remain optional and activate only when you sign in or join an online room.

| Capability | Offline mode (default) | Optional Cloudflare cloud |
| --- | --- | --- |
| **Chess engine** | Stockfish 19 WASM in a browser Web Worker (700 to 2400 Elo bots) | Post-game Stockfish 19 review on saved online matches |
| **Adaptive placement** | 12 to 15 puzzle Glicko-2 Computerized Adaptive Testing (CAT) assessment | Syncs validated rating and weekly progress |
| **Academy curriculum** | 6 mastery modules, 4 study methodologies, and 16 International Chess Federation (FIDE)-verified drills | Hybrid Global Weekly League via Cloudflare D1 |
| **Retention and sprints** | SuperMemo-2 (SM-2) spaced repetition, 3-minute Puzzle Rush, and Pass & Play | Server-verified player-versus-player (PvP) Elo rankings |
| **Analysis lab** | Universal Chess Interface (UCI) evaluation bar, move quality (`!!`, `!`, `✓`, `?!`, `?`, `??`), MultiPV top-3 lines in Standard Algebraic Notation (SAN), and Forsyth-Edwards Notation (FEN) or Portable Game Notation (PGN) import/export | Shareable `/play/482910` invite rooms over Cloudflare Durable Objects WebSockets |
| **Identity and data** | Browser `localStorage` and hardened JSON backup export/import | Optional Google Sign-In storing zero personally identifiable information (PII) |

When you choose Google Sign-In, the Cloudflare Worker verifies the RSASSA-PKCS1-v1_5 with SHA-256 (RS256) ID token against Google's JSON Web Key Set (JWKS). It discards your email, name, and avatar in memory and stores only a keyed Hash-based Message Authentication Code with SHA-256 (HMAC-SHA256) subject hash, chosen display name, and unique `#4829` badge.

## Architecture

The browser PWA executes chess rules and Stockfish 19 WASM locally, while a single Cloudflare Worker serves edge metadata, API routes, D1 storage, and Durable Object match rooms.

```mermaid
flowchart LR
  subgraph Client["Browser PWA"]
    UI["React 19 + Vite UI"]
    SF["Stockfish 19 WASM Worker"]
    UI <--> SF
  end

  subgraph Edge["Cloudflare Worker"]
    Router["Worker API + HTMLRewriter"]
    D1["Cloudflare D1 SQLite"]
    DO["MatchRoom Durable Object"]
    Router --> D1
    Router <--> DO
  end

  JWKS["Google Public JWKS"]

  UI <-->|"HTTPS / WSS"| Router
  Router -->|"RS256 Verify"| JWKS
```

The stack combines zero-dependency browser libraries with edge primitives from the Cloudflare Workers platform.

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, custom CSS design system, Lucide icons, self-hosted Fontsource fonts |
| **Chess and engine** | Stockfish 19 WASM (`stockfish-19-lite-single.wasm`), `chess.js` FIDE rules, Glicko-2 CAT, SM-2 scheduler |
| **PWA runtime** | `vite-plugin-pwa`, Workbox precaching, Web Audio synthesizer, bilingual English and Spanish dictionary |
| **Edge backend** | Cloudflare Workers, `HTMLRewriter`, Cloudflare D1 SQLite, `MatchRoom` Durable Objects, weekly Cron Trigger |
| **Quality gates** | Vitest unit tests, Oxlint, strict TypeScript (`tsconfig.app.json` and `tsconfig.worker.json`), GitHub Actions CI |

## Project layout

Repository directories separate framework-agnostic chess logic, React surfaces, static PWA assets, and Cloudflare Worker handlers.

```text
├── public/               # Stockfish 19 WASM, icons, _headers, SEO files
├── migrations/           # Cloudflare D1 SQL migrations (0001, 0002)
├── worker/               # Cloudflare Worker API, JWKS auth, MatchRoom DO
│   ├── index.ts          # Entrypoint (/api/*, /play/*, /privacy, /terms)
│   ├── api.ts            # Profiles, validated check-ins, leaderboards
│   ├── match-room.ts     # WebSocket Hibernation PvP room with chess.js
│   └── legal.ts          # Server-rendered bilingual /privacy and /terms
└── src/
    ├── assets/           # Brand icon and optimized WebP media assets
    ├── core/             # Pure TS modules: chess, engine, cloud, training
    │   └── __tests__/    # Vitest unit test suite (core and Worker crypto)
    ├── data/             # 16 drills, 36 CAT puzzles, 6 modules, 4 methods
    ├── design-system/    # CSS tokens, responsive layout, accessible UI
    ├── components/       # ChessBoard, EvalBar, PlayerStrip, OnlineArena
    ├── state/            # AppContext (History routing, theme, local/cloud)
    └── surfaces/         # Onboarding, Home, Learn, Arena, Profile views
```

## Getting started

You can run ELOQUEST locally as an offline PWA or with the full Cloudflare Workers, D1, and Durable Objects stack.

### Prerequisites

Install [Node.js 22 or newer](https://nodejs.org/) with `npm`.

### Offline-only local development

Install dependencies and start the Vite development server to run the full offline academy and Stockfish 19 engine on `http://localhost:5173`.

```bash
npm install
npm run dev
```

### Full-stack local development

Create `.dev.vars` from the example template, apply local D1 migrations, build the frontend, and start Wrangler on `http://localhost:8787`.

```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run build
npm run dev:worker
```

You can run `npm run dev` alongside `npm run dev:worker`. Vite proxies `/api/*`, `/privacy`, `/terms`, and WebSocket upgrades to `http://127.0.0.1:8787`.

### Available scripts

Run these `npm` commands from the repository root during development, verification, and deployment.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the local Vite dev server with Worker API proxying |
| `npm run dev:worker` | Run the local Cloudflare Worker, D1, and Durable Objects runtime |
| `npm run build` | Type-check the app and build the production PWA into `dist/` |
| `npm run preview` | Serve the production `dist/` bundle locally via Vite |
| `npm test` | Run the Vitest unit test suite for core chess, CAT, storage, and Worker crypto |
| `npm run lint` | Run Oxlint across the codebase |
| `npm run cf:types` | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc` |
| `npm run typecheck:worker` | Type-check `worker/` against `tsconfig.worker.json` |
| `npm run db:migrate:local` | Apply Cloudflare D1 SQL migrations to the local database |
| `npm run db:migrate:remote` | Apply Cloudflare D1 SQL migrations to production D1 |
| `npm run deploy:worker` | Build the PWA and deploy assets and Worker code to Cloudflare |

## Third-party acknowledgments

ELOQUEST builds on open-source chess engines, rules libraries, icons, and typefaces.

- [Stockfish.js 19 (`nmrugg/stockfish.js`)](https://github.com/nmrugg/stockfish.js) by Chess.com, LLC, licensed under GPLv3
- [Stockfish (`official-stockfish/Stockfish`)](https://github.com/official-stockfish/Stockfish), licensed under GPLv3
- [chess.js](https://github.com/jhlywa/chess.js) for FIDE move generation and validation
- [Lucide](https://lucide.dev/) for crisp interface iconography
- [Fontsource](https://fontsource.org/) for self-hosted Plus Jakarta Sans, DM Sans, and JetBrains Mono fonts

## Documentation and license

Read these project documents before self-hosting, reporting vulnerabilities, or opening pull requests.

- [Deployment guide](./DEPLOYMENT.md) for Cloudflare Workers, D1, Durable Objects, custom domains, and Google Sign-In setup
- [Security policy](./SECURITY.md) for private vulnerability reporting and security scope
- [Contributing guide](./CONTRIBUTING.md) for workflow conventions, testing checks, and writing standards
- [Changelog](./CHANGELOG.md) for release history and notable changes
- [Code of conduct](./CODE_OF_CONDUCT.md) for community participation standards
- [GNU General Public License v3.0](./LICENSE) for full GPL-3.0 licensing terms compatible with Stockfish 19 WASM
