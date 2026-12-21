# ELOQUEST — Interactive Chess Academy & Stockfish 19 Coach (PWA)

A 100% client-side, offline-first Progressive Web App for chess mastery — powered by **Stockfish 19 WASM** running directly inside a browser Web Worker, **chess.js** FIDE rules, **SM-2 Spaced Repetition**, and a centralized **Editorial Forest & Coral** design system.

## Key Features

- **100% Client-Side & Offline-First PWA**: Installable directly from the website on desktop and mobile (`manifest.webmanifest`, Workbox precaching including Stockfish 19 WASM, offline indicator, and update prompts).
- **Stockfish 19 WASM Engine in Web Worker**:
  - Calibrated AI opponents from **700 ELO (Beginner)** to **2400 ELO (Grandmaster)** via UCI `Skill Level` / `UCI_Elo`.
  - Real-time centipawn & mate-in-N (`M3`) evaluation bar using a Lichess win-probability curve.
  - Genuine move quality classification (`!!`, `!`, `✓`, `?!`, `?`, `??`) with Coach Nova explanations.
  - **Stockfish Analysis Lab** with **MultiPV Top-3 Engine Lines** converted to SAN, FEN/PGN import/export, and saved game review.
- **Pro Interactive Chessboard**: Drag-and-drop + click-to-move, full pawn promotion picker (`Q/R/B/N`), board flip, captured pieces + material balance, golden clocks with Fischer increment, SVG coach arrows, and 4 board themes (`Forest`, `Walnut`, `Slate`, `Obsidian`).
- **Academy & Training**:
  - Interactive 3-puzzle placement test & personalized training plan.
  - 6 Mastery Roadmap modules + 4 Methodologies + 16 FIDE-verified drills (White & Black to move).
  - **SM-2 Spaced Repetition** scheduler for long-term tactical retention.
  - **Puzzle Rush (3 min)** speed sprint + **Pass & Play vs Friend** mode.
- **Analytics, Tracking & Portability**:
  - Circular accuracy ring, weekly league podium, 5-axis skill radar, ELO progression chart, local game archive, bilingual **EN / ES** UI, Light/Dark themes, and JSON backup export/import.

## Architecture

```text
src/
├── core/                  # Framework-agnostic libraries (zero React imports, unit-tested)
│   ├── chess/             # ChessRules (chess.js), MoveClassifier, Staunton SVG pieces
│   ├── engine/            # UciParser, StockfishService (Web Worker UCI queue)
│   ├── training/          # SrsScheduler (SM-2), RatingEngine (Elo/Streaks), CoachAdvisor
│   ├── audio/             # Zero-dependency Web Audio synthesizer
│   ├── storage/           # Versioned persistence + JSON backup import/export
│   ├── pwa/               # Install prompt capture, iOS detection, SW updates
│   ├── i18n/              # Bilingual EN / ES dictionary
│   └── utils/             # Base-path-safe asset resolver (root & /ELOQUEST/)
├── design-system/         # Centralized Vanilla CSS tokens, layout, & pure UI primitives
├── data/                  # Methodologies, diagnostic puzzles, 16-puzzle bank, roadmap, league
├── state/                 # AppContext bridging core libraries to UI surfaces
├── components/            # ChessBoard, EvalBar, MoveHistoryPanel, Charts, NavigationShell, PWA UX
└── surfaces/              # Onboarding, Home, Learn, Arena, Profile screens
```

## Scripts

```bash
npm install
npm run dev              # Local development server
npm test                 # Run Vitest suite (rules, UCI parser, classifier, SRS, puzzle legality)
npm run build            # Build root-domain PWA (eloquest.hasielhassan.com) + 404.html
npm run build:gh-subpath # Build subpath PWA (hasielhassan.com/ELOQUEST/)
npm run preview          # Preview production PWA locally
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) for Cloudflare Pages & GitHub Pages setup and GitHub Actions workflows.
