# Contributing to ELOQUEST

Thank you for contributing to ELOQUEST. This guide covers local prerequisites, branch workflow, required checks, writing standards, and licensing terms.

## Prerequisites

Install these tools before cloning the repository:

- [Node.js 22 or newer](https://nodejs.org/) with `npm`
- Git for branch management and pull requests
- Wrangler (installed automatically as a project dev dependency) if you plan to test Cloudflare Workers, D1, or Durable Objects locally

## Development workflow

Fork the repository, work on a focused feature branch, and open a pull request against `main`.

1. Fork the [ELOQUEST repository](https://github.com/hasielhassan/ELOQUEST) and clone your fork locally.
2. Install dependencies with `npm install`.
3. Create a descriptive branch from `main` (for example, `feat/board-keyboard-hints` or `fix/clock-increment`).

```bash
git checkout -b fix/clock-increment
```

4. Run the local development server for frontend work (`npm run dev`), or follow the [Deployment guide](./DEPLOYMENT.md) to run the local Cloudflare Worker stack (`npm run dev:worker`).
5. Keep each pull request scoped to one logical change.

## Verification checklist

The `main` branch requires the Continuous Integration (CI) `verify` check to pass before merging. Run all four checks locally before opening or updating your pull request.

```bash
npm test
npm run lint
npm run typecheck:worker
npm run build
```

Add or update Vitest unit tests under `src/core/__tests__/` whenever you change chess rules, Universal Chess Interface (UCI) parsing, adaptive placement, persistence, or Cloudflare Worker security helpers.

## Pull request expectations

Reviewers check every pull request against these quality standards:

- **Offline-first parity**: Core training, puzzles, and Stockfish 19 WebAssembly (WASM) features must work without network access or a cloud account.
- **Accessibility and responsive design**: Preserve keyboard navigation, screen-reader labels, Web Content Accessibility Guidelines (WCAG) 2.2 AA color contrast, and touch targets of at least 44 by 44 CSS pixels on mobile viewports.
- **Bilingual support**: Add matching English (`en`) and Spanish (`es`) strings in `src/core/i18n/translations.ts` for any new user-facing copy.
- **Zero personally identifiable information (PII)**: Never store email addresses, real names, avatars, or raw Internet Protocol (IP) addresses in Cloudflare D1 or logs.

## Documentation and copy style

Write user-facing documentation and interface microcopy in active voice using direct `you` phrasing:

- Use sentence case for headings (`H1` through `H6`) and UI labels.
- Keep sentences short and concrete; avoid filler words like `easy`, `simple`, `quick`, `seamless`, `very`, or `just`.
- Avoid em dashes; use colons, commas, parentheses, or separate sentences instead.
- Expand acronyms on first use within each document.
- Use descriptive link text rather than bare filenames or URLs.

## Security and community standards

Do not open public issues for security vulnerabilities. Follow the [Security policy](./SECURITY.md) to submit a private report via GitHub Security Advisories.

All contributors and maintainers follow the [Code of conduct](./CODE_OF_CONDUCT.md).

## License

ELOQUEST is distributed under the [GNU General Public License v3.0](./LICENSE) to remain compatible with bundled Stockfish 19 WASM. By submitting a pull request, you agree that your contributions are licensed under GPL-3.0.
