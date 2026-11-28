import type { VitePWAOptions } from 'vite-plugin-pwa';

/**
 * Service worker caching rules (Req 6.4: the timekeeping view must start without a network).
 *
 * - The app shell (index.html and all hashed assets) is precached and every client-side
 *   navigation falls back to the precached index.html.
 * - API calls are never cached: `runtimeCaching` stays empty and `/api` and `/health` are
 *   excluded from the navigation fallback, so downloads (CSV, PDF) and the SSE stream always
 *   reach the server. Time records are queued by the app itself (task 16.1), not by the worker.
 * - A new worker waits until the user accepts the update (see UpdatePrompt).
 */
export const API_PATH_PATTERNS: readonly RegExp[] = [/^\/api(\/|$)/, /^\/health(\/|$)/];

export const workboxOptions = {
  globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
  navigateFallback: '/index.html',
  navigateFallbackDenylist: [...API_PATH_PATTERNS],
  cleanupOutdatedCaches: true,
  clientsClaim: true,
  skipWaiting: false,
  runtimeCaching: [],
} satisfies NonNullable<VitePWAOptions['workbox']>;
