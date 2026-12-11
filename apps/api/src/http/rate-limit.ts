/**
 * Fixed-window rate limit for public, unauthenticated endpoints whose handlers
 * rebuild derived views (results, start lists, standings) on every request.
 * Unlike the failure-counting attempt limiters, every request counts here —
 * successful reads are the expensive case — and the window is per client
 * address (`request.ip`, i.e. behind a trusted proxy the forwarded address).
 * Like the default attempt limiters the counters live in memory.
 */
import type { FastifyRequest } from 'fastify';
import { HttpError } from './errors.js';

export interface FixedWindowRateLimitOptions {
  /** Requests allowed per client address and window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Epoch milliseconds clock. */
  now: () => number;
  /** Error message for a rejected request. */
  message?: string;
}

/** Sweeps expired counters once the map grows past this many client addresses. */
const SWEEP_AT = 10_000;

/** Public read budget: 300 requests per minute and client address is far above browsing (the results page polls every 20 s) and bounds view-rebuild abuse. */
export const PUBLIC_READ_RATE_LIMIT = 300;
export const PUBLIC_READ_WINDOW_MS = 60_000;

export function createFixedWindowRateLimit(
  options: FixedWindowRateLimitOptions,
): (request: FastifyRequest) => Promise<void> {
  const counters = new Map<string, { windowStart: number; count: number }>();
  const sweep = (now: number): void => {
    for (const [key, entry] of counters) {
      if (now - entry.windowStart >= options.windowMs) counters.delete(key);
    }
  };
  return async (request) => {
    const now = options.now();
    if (counters.size > SWEEP_AT) sweep(now);
    const key = request.ip;
    const current = counters.get(key);
    const entry =
      current === undefined || now - current.windowStart >= options.windowMs
        ? { windowStart: now, count: 0 }
        : current;
    entry.count += 1;
    counters.set(key, entry);
    if (entry.count > options.limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.windowStart + options.windowMs - now) / 1000),
      );
      throw new HttpError(
        429,
        'too_many_requests',
        options.message ?? 'Too many requests. Try again later.',
        {
          'Retry-After': String(retryAfterSeconds),
        },
      );
    }
  };
}
