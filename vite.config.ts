import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function normalizeBase(raw?: string): string {
  if (!raw || raw === '/') return '/';
  const withLead = raw.startsWith('/') ? raw : `/${raw}`;
  return withLead.endsWith('/') ? withLead : `${withLead}/`;
}

export default defineConfig(() => {
  const base = normalizeBase(process.env.VITE_BASE_PATH);

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeManifestIcons: false,
        manifest: {
          id: base,
          name: 'ELOQUEST: Chess Academy & Stockfish 19 Arena',
          short_name: 'ELOQUEST',
          description:
            'Offline-first chess academy and arena powered by Stockfish 19 WebAssembly, SM-2 spaced repetition drills, Puzzle Rush, MultiPV analysis, and optional cloud sync and live PvP.',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'any',
          theme_color: '#f4f7f5',
          background_color: '#f4f7f5',
          categories: ['games', 'education', 'sports'],
          icons: [
            {
              src: 'icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-maskable-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: 'icons/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: 'screenshots/desktop-arena.png',
              sizes: '1280x800',
              type: 'image/png',
              form_factor: 'wide',
              label: 'ELOQUEST Chess Arena & Stockfish 19 Coach on desktop',
            },
            {
              src: 'screenshots/mobile-pwa.png',
              sizes: '390x844',
              type: 'image/png',
              form_factor: 'narrow',
              label: 'ELOQUEST mobile PWA chess board, eval bar, and navigation',
            },
          ],
          shortcuts: [
            {
              name: 'Play Stockfish 19',
              short_name: 'Play AI',
              url: `${base}arena`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
            {
              name: 'Academy & Drills',
              short_name: 'Learn',
              url: `${base}learn`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
            {
              name: 'Score & Analytics',
              short_name: 'Profile',
              url: `${base}profile`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
          ],
        },
        workbox: {
          // Ensure Stockfish 19 lite-single WASM (~1.85 MB) and self-hosted Latin fonts are precached for offline play
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // Avoid duplicate manifest/icon precache entries and keep heavy images out of eager precache
          globPatterns: ['**/*.{js,css,html,woff2,wasm}'],
          // Protect precache budget from future optional ML/TTS WASM runtimes, packs, and bot assets
          // while keeping engine/stockfish-19-lite-single.wasm precached for instant offline play
          globIgnores: [
            '**/onnx*.wasm',
            '**/ort-wasm*.wasm',
            '**/kokoro*.wasm',
            '**/piper*.wasm',
            '**/packs/**',
            '**/bots/**',
          ],
          cleanupOutdatedCaches: true,
          navigateFallback: `${base}index.html`,
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/(?:es\/)?(?:privacy|terms)(?:\/|$)/,
            /^\/(?:robots\.txt|sitemap\.xml|llms\.txt|favicon\.ico|og-card\.png)$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/.*\.(?:webp|png|jpg|jpeg|svg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'eloquest-images',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
              },
            },
            {
              urlPattern: /\/icons\/.*\.png$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'eloquest-icons',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
              },
            },
            {
              urlPattern: /\/bots\//i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'eloquest-bot-assets',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 60,
                },
              },
            },
            {
              urlPattern: /\/packs\//i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'eloquest-packs',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
              },
            },
          ],
        },
      }),
    ],
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
          ws: true,
        },
        '/privacy': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
        '/terms': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
        '/es/privacy': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
        '/es/terms': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
      },
    },
  };
});
