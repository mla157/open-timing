import { describe, expect, it } from 'vitest';
import { workboxOptions } from './workbox-options';

describe('service worker caching rules', () => {
  it('precaches the app shell for offline use (Req 6.4)', () => {
    expect(workboxOptions.navigateFallback).toBe('/index.html');
    expect(workboxOptions.globPatterns.join(',')).toMatch(/js/);
    expect(workboxOptions.globPatterns.join(',')).toMatch(/html/);
    expect(workboxOptions.globPatterns.join(',')).toMatch(/css/);
  });

  it('never caches API responses', () => {
    // No runtime caching rule exists, so only precached files are ever served from the cache.
    expect(workboxOptions.runtimeCaching).toEqual([]);
  });

  it.each([
    '/api/events',
    '/api/events/e1/stream',
    '/api/events/e1/results.csv',
    '/api/openapi.json',
    '/health',
  ])('does not answer the navigation to %s with the app shell', (path) => {
    expect(workboxOptions.navigateFallbackDenylist.some((rule) => rule.test(path))).toBe(true);
  });

  it.each(['/', '/login', '/events/e1/timekeeping', '/apiary', '/healthy-living'])(
    'answers the page %s with the app shell',
    (path) => {
      expect(workboxOptions.navigateFallbackDenylist.some((rule) => rule.test(path))).toBe(false);
    },
  );

  it('waits for the user before a new version takes over', () => {
    expect(workboxOptions.skipWaiting).toBe(false);
  });
});
