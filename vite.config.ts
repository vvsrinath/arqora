import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['favicon.svg','icons/icon.svg'],
    manifest: {
      name: 'ARQORA — From Hand Sketch to Architectural Reality',
      short_name: 'ARQORA',
      description: 'Offline-first architecture design, drafting and presentation environment.',
      theme_color: '#1C1B17', background_color: '#FAF9F6', display: 'standalone',
      start_url: '/', scope: '/',
      icons: [
        {src:'icons/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
        {src:'icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
        {src:'icons/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
        {src:'icons/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'},
      ],
      shortcuts: [
        {name:'Trace a sketch', short_name:'Trace', url:'/?view=trace'},
        {name:'Draw', short_name:'Draw', url:'/?view=draw'},
        {name:'Jury Review', short_name:'Jury', url:'/?view=review'},
      ],
    },
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,woff2,wasm}'],
      // pdf.js (453 KB) + worker (1.2 MB) are NOT precached: they download only when a PDF is opened (Trace), then CacheFirst offline.
      globIgnores: ['**/pdf-*.js', '**/pdf.worker*.mjs', '**/polygon-clipping*.js', '**/es-*.js'], // es-*.js = pdf-lib chunk (on-demand only)
      runtimeCaching: [{
        urlPattern: /\/assets\/(pdf|es-)/ ,
        handler: 'CacheFirst',
        options: { cacheName: 'arqora-pdfjs', expiration: { maxEntries: 4, maxAgeSeconds: 60*60*24*30 } },
      }],
    }
  })],
  build: { chunkSizeWarningLimit: 1200 }
});
