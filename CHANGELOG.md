# Changelog

All notable changes to ELOQUEST are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-26

### Added

- Offline-first chess academy and arena Progressive Web App (PWA) powered by Stockfish 19 WebAssembly (WASM) running in a browser Web Worker (`700` to `2400` Elo bots, evaluation bar, move quality classifier, MultiPV top-3 analysis lab, and Forsyth-Edwards Notation / Portable Game Notation import and export).
- 12 to 15 puzzle Glicko-2 Computerized Adaptive Testing (CAT) placement assessment, 6 mastery roadmap modules, 4 study methodologies, 16 International Chess Federation (FIDE)-verified drills, SuperMemo-2 (SM-2) spaced repetition, 3-minute Puzzle Rush, and Pass & Play mode.
- Optional Cloudflare Workers cloud stack with zero personally identifiable information (PII) Google Sign-In (`RS256` JSON Web Key Set verification and keyed `HMAC-SHA256` subject hashing), Cloudflare D1 hybrid leaderboards, `MatchRoom` Durable Objects WebSocket multiplayer, bilingual `/privacy` and `/terms` endpoints, and weekly 18-month retention cleanup Cron Trigger.
- Clean History Application Programming Interface (API) routes (`/`, `/learn`, `/arena`, `/profile`, `/play/:code`) with Spanish `/es/` prefixes, backwards-compatible hash route redirects, and real HTTP 404 responses for unknown paths.
- Cloudflare Worker `HTMLRewriter` edge metadata injection for per-route canonical URLs, `hreflang` alternates, Open Graph cards, Twitter cards, JSON-LD structured data, and live `/play/:code` room invite previews.
- Pre-rendered semantic overview inside `index.html`, plus `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`, `public/favicon.ico`, `public/og-card.png`, and `docs/github-social-preview.png`.
- Padded Android maskable PWA icons (`icon-maskable-192.png` and `icon-maskable-512.png`), PWA manifest screenshots, and optimized WebP content media assets.
- Full keyboard navigation, screen-reader announcements, touch drag offset ghosting, and accessible promotion dialog for `ChessBoard`, plus shared `PlayerStrip`, accessible `Modal` focus trapping, and three-way (`light`, `dark`, `system`) theme support.
- Community governance files (`CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, pull request template, and structured GitHub issue forms), Continuous Integration workflow, hardened JSON backup validation, Vitest unit test suite, GNU General Public License v3.0 (`GPL-3.0`) licensing, and GitHub Private Vulnerability Reporting.

### Changed

- Upgraded design system tokens to meet Web Content Accessibility Guidelines (WCAG) 2.2 AA contrast across light and dark themes, including dark forest ink on Coral actions and full `prefers-reduced-motion` support.
- Hardened mobile PWA layout with safe-area insets, dynamic viewport height (`dvh`), 44px touch targets on coarse pointers, labeled bottom navigation, and iOS Safari audio unlock and focus-zoom prevention.
- Derived the `wss://` Content Security Policy (CSP) origin dynamically from `vars.APP_ORIGIN` in `worker/index.ts`, added `Vary: Accept-Language` on legal routes, eliminated duplicate Workbox precache entries, and deferred Stockfish 19 WASM boot until needed.
- Rebuilt repository documentation (`README.md`, `DEPLOYMENT.md`, `SECURITY.md`, `.dev.vars.example`) and `package.json` metadata to follow active-voice technical writing standards.

### Fixed

- Fixed touch piece dragging threshold tracking on high-refresh-rate mobile screens and vertical `EvalBar` orientation when playing as Black.
- Fixed captured piece rendering in online player-versus-player (PvP) matches, offline reconnect timer throttling, and Stockfish WASM retry behavior after initialization failure.
- Added `nmrugg/stockfish.js` (Chess.com, LLC, GPLv3) attribution alongside `official-stockfish/Stockfish` across documentation and legal notices.
