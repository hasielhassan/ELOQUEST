import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import './design-system/tokens.css';
import './design-system/base.css';
import './design-system/components.css';
import './design-system/layout.css';
import { pwaManager } from './core/pwa/PwaManager';
import App from './App';

// Register VitePWA Service Worker for full offline support (including Stockfish 19 WASM)
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    pwaManager.registerUpdateHandler(() => updateSW(true));
  },
  onOfflineReady() {
    // Offline precache complete
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
