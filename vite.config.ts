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
        manifest: {
          id: base,
          name: 'ELOQUEST — Interactive Chess Academy',
          short_name: 'ELOQUEST',
          description:
            '100% client-side chess academy with Stockfish 19 WASM AI coaching, SM-2 tactical drills, Puzzle Rush, and MultiPV analysis.',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait-primary',
          theme_color: '#365949',
          background_color: '#f8faf8',
          categories: ['games', 'education', 'sports'],
          icons: [
            {
              src: 'icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'icons/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Play Stockfish 19',
              short_name: 'Play AI',
              url: `${base}#/arena`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
            {
              name: 'Academy & Drills',
              short_name: 'Learn',
              url: `${base}#/learn`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
            {
              name: 'Score & Analytics',
              short_name: 'Profile',
              url: `${base}#/profile`,
              icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
            },
          ],
        },
        workbox: {
          // Ensure Stockfish 19 lite-single WASM (~1.8MB) and self-hosted fonts are fully precached for offline play
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,wasm,woff2,webmanifest}'],
          cleanupOutdatedCaches: true,
          navigateFallback: `${base}index.html`,
          navigateFallbackDenylist: [/^\/api\//, /^\/privacy$/, /^\/terms$/],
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
      },
    },
  };
});
