/** Exponential backoff with jitter for retries of uploads and clock-offset measurements. */

export interface BackoffOptions {
  /** Delay before the first retry. Default 1000 ms. */
  baseMs?: number;
  /** The delay never exceeds this. Default 30000 ms. */
  maxMs?: number;
  /** Growth per failed attempt. Default 2. */
  factor?: number;
  /** Relative spread of the delay, 0.2 = ±20 %. Default 0.2. */
  jitter?: number;
}

export const DEFAULT_BACKOFF: Required<BackoffOptions> = {
  baseMs: 1000,
  maxMs: 30_000,
  factor: 2,
  jitter: 0.2,
};

/**
 * Delay before retry number `attempt` (0 = the first retry), in whole ms. `random` returns a
 * number in [0, 1). The result is within [0, maxMs].
 */
export function backoffDelayMs(
  attempt: number,
  options: BackoffOptions = {},
  random: () => number = Math.random,
): number {
  const { baseMs, maxMs, factor, jitter } = { ...DEFAULT_BACKOFF, ...options };
  const raw = baseMs * Math.pow(factor, Math.max(0, attempt));
  const spread = 1 - jitter + 2 * jitter * random();
  return Math.max(0, Math.min(maxMs, Math.round(raw * spread)));
}
