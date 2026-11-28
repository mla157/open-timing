import { describe, expect, it } from 'vitest';
import { backoffDelayMs } from './backoff';

describe('backoffDelayMs', () => {
  const noJitter = { jitter: 0 };

  it('doubles the delay with every failed attempt', () => {
    const delays = [0, 1, 2, 3, 4].map((n) => backoffDelayMs(n, noJitter, () => 0.5));
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000]);
  });

  it('never exceeds the maximum', () => {
    expect(backoffDelayMs(10, noJitter, () => 0.5)).toBe(30_000);
    expect(backoffDelayMs(100, { maxMs: 5000, jitter: 0.5 }, () => 0.999)).toBe(5000);
  });

  it('spreads the delay by the jitter, ±20 % by default', () => {
    expect(backoffDelayMs(0, {}, () => 0)).toBe(800);
    expect(backoffDelayMs(0, {}, () => 0.5)).toBe(1000);
    expect(backoffDelayMs(0, {}, () => 0.999)).toBe(1200);
  });

  it('honors base and factor', () => {
    expect(backoffDelayMs(2, { baseMs: 100, factor: 3, jitter: 0 })).toBe(900);
  });

  it('treats a negative attempt like the first', () => {
    expect(backoffDelayMs(-3, noJitter)).toBe(1000);
  });
});
