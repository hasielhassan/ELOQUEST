import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
// Self-hosted Latin + Latin-ext subsets only (eliminates unused Cyrillic/Greek/Vietnamese WOFF2 bundles)
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-ext-500.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/dm-sans/latin-ext-700.css';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-ext-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-ext-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-ext-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-ext-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import '@fontsource/plus-jakarta-sans/latin-ext-800.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-ext-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import '@fontsource/jetbrains-mono/latin-ext-600.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/jetbrains-mono/latin-ext-700.css';
import './design-system/tokens.css';
import './design-system/base.css';
import './design-system/components.css';
import './design-system/layout.css';
import { pwaManager } from './core/pwa/PwaManager';
import App from './App';

const SW_UPDATE_THROTTLE_MS = 15 * 60 * 1000;

// Register VitePWA Service Worker for offline support (including Stockfish 19 WASM)
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    pwaManager.registerUpdateHandler(() => updateSW(true));
  },
  onOfflineReady() {
    pwaManager.markOfflineReady();
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration || typeof document === 'undefined') return;
    let lastCheckedAt = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheckedAt < SW_UPDATE_THROTTLE_MS) return;
      lastCheckedAt = now;
      void registration.update().catch(() => {
        // Ignore transient offline or network errors while checking for SW updates
      });
    });
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
