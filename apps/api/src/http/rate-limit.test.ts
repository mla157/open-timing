import { describe, expect, it } from 'vitest';
import { createFixedWindowRateLimit } from './rate-limit.js';

describe('fixed-window rate limit', () => {
  it('allows the limit and then rejects with 429 and Retry-After until the window ends', async () => {
    let now = 1_000_000;
    const limit = createFixedWindowRateLimit({ limit: 3, windowMs: 60_000, now: () => now });
    const from = (ip: string) => ({ ip }) as never;

    await limit(from('1.2.3.4'));
    await limit(from('1.2.3.4'));
    await limit(from('1.2.3.4'));
    await expect(limit(from('1.2.3.4'))).rejects.toMatchObject({
      statusCode: 429,
      code: 'too_many_requests',
      headers: { 'Retry-After': '60' },
    });
    // Other client addresses have their own budget.
    await limit(from('5.6.7.8'));
    // After the window the counter starts over.
    now += 60_000;
    await limit(from('1.2.3.4'));
  });
});
