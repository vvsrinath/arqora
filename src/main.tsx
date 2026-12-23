import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './design-system.css';
// PWA: prompt-mode updates — user chooses when to restart (no surprise reloads mid-drawing).
(async () => {
  try {
    const { registerSW } = await import('virtual:pwa-register');
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        (window as any).__arqoraUpdate = updateSW;
        window.dispatchEvent(new Event('arqora:update-ready'));
      },
      onOfflineReady() { /* shell cached — app works offline after first load */ },
    });
    (window as any).__arqoraUpdate = updateSW;
  } catch { /* dev / unsupported: app still runs without SW */ }
})();
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
