# ELOQUEST Deployment Guide

## Recommended Platform: Cloudflare Pages (`eloquest.hasielhassan.com`)

Between **Cloudflare Pages (Free Tier)** and **GitHub Pages (Free Tier)**, **Cloudflare Pages at `eloquest.hasielhassan.com`** is strongly recommended for this PWA:

| Feature | Cloudflare Pages (`eloquest.hasielhassan.com`) | GitHub Pages (`hasielhassan.com/ELOQUEST/`) |
| --- | --- | --- |
| **PWA Scope & Installability** | Clean root scope (`/`) — zero subpath conflicts with other apps on `hasielhassan.com` | Subpath scope (`/ELOQUEST/`) — requires matching `VITE_BASE_PATH=/ELOQUEST/` |
| **Custom Headers (`_headers`)** | Supported natively (`application/wasm`, immutable cache for Stockfish WASM, `no-cache` for `sw.js`) | Not customizable |
| **Bandwidth & Edge CDN** | Unlimited free bandwidth on Cloudflare's global edge network | Soft 100 GB/month limit |
| **Preview Deployments** | Automatic unique URL per Pull Request | Single live environment |

Both options are fully configured and ready to use out of the box!

---

## Option A: Deploy to Cloudflare Pages (`eloquest.hasielhassan.com`) — Recommended

### Method 1: Native Cloudflare Git Integration (Simplest)
1. Push this repository to GitHub.
2. In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select the repository and set:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Environment variable:** `VITE_BASE_PATH=/`
4. Under **Custom Domains**, add `eloquest.hasielhassan.com` (Cloudflare automatically creates the CNAME & SSL certificate if `hasielhassan.com` DNS is on Cloudflare).

### Method 2: GitHub Actions (`.github/workflows/deploy-cloudflare-pages.yml`)
Add two repository secrets in GitHub → **Settings → Secrets and variables → Actions**:
- `CLOUDFLARE_API_TOKEN` (Cloudflare API token with `Cloudflare Pages: Edit` permission)
- `CLOUDFLARE_ACCOUNT_ID` (your Cloudflare Account ID)

Every push to `main` automatically runs unit tests, builds the PWA, and deploys to Cloudflare Pages.

---

## Option B: Deploy to GitHub Pages (`hasielhassan.com/ELOQUEST/` or `eloquest.hasielhassan.com`)

1. Push this repository to GitHub (named `ELOQUEST` under the same GitHub account hosting `hasielhassan.com`, or any repo if using subdomain `eloquest.hasielhassan.com`).
2. In GitHub → **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Base path selection:
   - For **`hasielhassan.com/ELOQUEST/`**: no changes needed — `.github/workflows/deploy-github-pages.yml` defaults to `VITE_BASE_PATH=/ELOQUEST/`.
   - For **`eloquest.hasielhassan.com`**: set repository variable `VITE_BASE_PATH` = `/` (Settings → Variables → Actions), and add custom domain `eloquest.hasielhassan.com` in Settings → Pages (with a `CNAME` DNS record pointing `eloquest` → `<username>.github.io`).
4. Disable or delete whichever workflow file you don't plan to use.

---

## Local Verification Commands

```bash
# Development server
npm run dev

# Run unit test suite (ChessRules, UciParser, MoveClassifier, SrsScheduler, RatingEngine, all Puzzles)
npm test

# Production build for root domain (eloquest.hasielhassan.com)
npm run build

# Production build for subpath (hasielhassan.com/ELOQUEST/)
npm run build:gh-subpath

# Preview production PWA build locally
npm run preview
```
