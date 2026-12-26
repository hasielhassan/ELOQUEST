# ELOQUEST — Interactive Chess Academy & Stockfish 19 Coach (PWA)

An offline-first Progressive Web App for chess mastery with an optional Cloudflare Workers cloud stack — powered by **Stockfish 19 WASM** running directly inside a browser Web Worker, **chess.js** FIDE rules, **SM-2 Spaced Repetition**, and a centralized **Editorial Forest & Coral** design system.

## Key Features

- **Offline-First PWA with Optional Cloud Stack**:
  - Works fully offline with zero account required (`localStorage`, JSON backup export/import, self-hosted `@fontsource` fonts, installable `manifest.webmanifest`, Workbox precaching including Stockfish 19 WASM, offline indicator, and update prompts).
  - **Optional Google Sign-In (Zero-PII, No Client Secret)**: Lazy-loads Google Identity Services only when clicked, cryptographically verifies the RS256 ID token against Google's public JWKS on the Cloudflare Worker, discards email/name/avatar in memory, and stores only a keyed `HMAC-SHA256` subject hash, chosen display name, and a unique `#XXXX` badge — with 1-click cloud account deletion and weekly 18-month retention cleanup.
  - **Hybrid Leaderboards (Cloudflare D1)**: Live Global Weekly League (with anti-spoof validated check-ins + seamless local offline fallback) and Server-Verified Online PvP Elo rankings.
  - **Real-Time Invite Multiplayer (Cloudflare Durable Objects)**: Instant 6-character room codes & shareable invite links (`#/arena?room=XXXXXX`) over WebSocket Hibernation with server-authoritative `chess.js` move validation, Fischer clocks, IP privacy, draw/resign/rematch, and post-game Stockfish 19 review.
  - **Built-in Legal & Attribution Hub**: Bilingual EN/ES Privacy Policy (`/privacy`), Terms of Service (`/terms`), and Open-Source Licenses (including Stockfish 19 GPLv3).
- **Stockfish 19 WASM Engine in Web Worker**:
  - Calibrated AI opponents from **700 ELO (Beginner)** to **2400 ELO (Grandmaster)** via UCI `Skill Level` / `UCI_Elo`.
  - Real-time centipawn & mate-in-N (`M3`) evaluation bar using a Lichess win-probability curve.
  - Genuine move quality classification (`!!`, `!`, `✓`, `?!`, `?`, `??`) with Coach Nova explanations.
  - **Stockfish Analysis Lab** with **MultiPV Top-3 Engine Lines** converted to SAN, FEN/PGN import/export, and saved game review.
- **Pro Interactive Chessboard**: Drag-and-drop + click-to-move, full pawn promotion picker (`Q/R/B/N`), board flip, captured pieces + material balance, golden clocks with Fischer increment, SVG coach arrows, and 4 board themes (`Forest`, `Walnut`, `Slate`, `Obsidian`).
- **Academy & Training**:
  - **Glicko-2 adaptive CAT placement assessment (12–15 puzzles)** & personalized training plan.
  - 6 Mastery Roadmap modules + 4 Methodologies + 16 FIDE-verified drills (White & Black to move).
  - **SM-2 Spaced Repetition** scheduler for long-term tactical retention.
  - **Puzzle Rush (3 min)** speed sprint + **Pass & Play vs Friend** mode.

## Architecture

```text
├── worker/                # Cloudflare Worker + SQLite Durable Objects + D1 API
│   ├── index.ts           # Entrypoint (/api/*, /privacy, /terms, Assets, Weekly Cron)
│   ├── api.ts             # Config, profiles, validated check-ins, leaderboards, rooms
│   ├── oauth.ts           # Optional Google GIS RS256 ID-token verifier (client ID only)
│   ├── jwks.ts            # Google public JWKS fetcher, cache, and RS256 key verifier
│   ├── match-room.ts      # MatchRoom Durable Object (WebSocket Hibernation + chess.js)
│   ├── crypto.ts          # Web Crypto HMAC, constant-time compare, HttpOnly cookies
│   ├── validation.ts      # Display name sanitization & anti-spoofing check-in bounds
│   ├── legal.ts           # Server-rendered /privacy & /terms HTML for OAuth crawlers
│   └── secrets.d.ts       # Typed Cloudflare Worker secret bindings
├── migrations/            # Cloudflare D1 SQL migrations (0001_initial.sql, 0002_session_version.sql)
└── src/
    ├── core/              # Framework-agnostic libraries (zero React imports, unit-tested)
    │   ├── chess/         # ChessRules (chess.js), MoveClassifier, Staunton SVG pieces
    │   ├── cloud/         # CloudService API client, GoogleGisClient & OnlineMatchClient
    │   ├── engine/        # UciParser, StockfishService (Web Worker UCI queue)
    │   ├── legal/         # Shared bilingual Privacy, Terms, and Stockfish GPLv3 notices
    │   ├── training/      # PlacementEngine (Glicko-2 CAT), SrsScheduler (SM-2), RatingEngine, CoachAdvisor
    │   ├── audio/         # Zero-dependency Web Audio synthesizer
    │   ├── storage/       # Versioned persistence + hardened JSON backup import/export
    │   ├── pwa/           # Install prompt capture, iOS detection, SW updates
    │   ├── i18n/          # Bilingual EN / ES dictionary
    │   └── utils/         # Base-path-safe static asset URL resolver
    ├── design-system/     # Centralized Vanilla CSS tokens, layout, & pure UI primitives
    ├── data/              # Methodologies, diagnostic puzzles, 16-puzzle bank, roadmap, league
    ├── state/             # AppContext bridging local & optional cloud state to UI
    ├── components/        # ChessBoard, OnlineArenaPanel, CloudIdentityCard, LegalModal, Charts
    └── surfaces/          # Onboarding, Home, Learn, Arena, Profile screens
```

## Scripts

```bash
npm install
npm run dev              # Local Vite dev server (proxies /api, /privacy, /terms to Wrangler)
npm run dev:worker       # Local Cloudflare Worker + D1 + Durable Objects runtime
npm test                 # Run Vitest suite (rules, UCI, CAT, Persistence, Worker crypto, validation, legal)
npm run lint             # Run Oxlint
npm run cf:types         # Regenerate Cloudflare Worker binding types
npm run typecheck:worker # Type-check Worker & Durable Objects
npm run build            # Type-check and build production PWA (eloquest.hasielhassan.com)
npm run deploy:worker    # Build & deploy to Cloudflare Workers
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) for Cloudflare Workers, D1, Durable Objects, and Google OAuth setup.

## Security

Please report security issues privately according to [SECURITY.md](./SECURITY.md).

## License

ELOQUEST is licensed under the **GNU General Public License v3.0** — see [LICENSE](./LICENSE) for the full license text (compatible with bundled Stockfish 19 WASM).
