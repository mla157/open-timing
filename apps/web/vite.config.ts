import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { workboxOptions } from './src/pwa/workbox-options.ts';

/** Where the dev server forwards `/api` and `/health`. */
const apiTarget = process.env['OPEN_TIMING_API_URL'] ?? 'http://localhost:3000';
const proxy = { '/api': apiTarget, '/health': apiTarget };

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // The app registers the service worker itself (src/pwa/register.ts), so that a new
      // version is only activated when the user agrees. An update must not reload a
      // timekeeping view in the middle of an event.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        id: '/',
        name: 'open-timing',
        short_name: 'open-timing',
        description: 'Open-Source-Zeitnahme für Sportveranstaltungen',
        lang: 'de',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0b57d0',
        background_color: '#ffffff',
        categories: ['sports', 'utilities'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: workboxOptions,
    }),
  ],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
