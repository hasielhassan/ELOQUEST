import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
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
