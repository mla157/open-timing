import { describe, expect, it } from 'vitest';
import { createRepositories } from '../db/repositories.js';
import { createTestDb, openMigratedDatabase } from '../test-helpers.js';
import { PersistentAttemptLimiter, type RateLimitStore } from './limiter.js';

describe('PersistentAttemptLimiter', () => {
  it('keeps failures and lockouts across a restart and drops expired entries', async () => {
    const db = await openMigratedDatabase(await createTestDb('sqlite'));
    try {
      const store = createRepositories(db).rateLimits;
      let now = 1_000_000;
      const options = { now: () => now };

      const first = await PersistentAttemptLimiter.load(options, store);
      for (let i = 0; i < 3; i++) await first.recordFailure('login:a');
      expect((await first.check('login:a')).blocked).toBe(false);

      // A second limiter ("restart") reads the stored counters and continues counting.
      const second = await PersistentAttemptLimiter.load(options, store);
      for (let i = 0; i < 3; i++) await second.recordFailure('login:a');
      expect((await second.check('login:a')).blocked).toBe(true);

      const third = await PersistentAttemptLimiter.load(options, store);
      expect(await third.check('login:a')).toEqual({
        blocked: true,
        blockedUntil: now + 10 * 60_000,
      });

      // Once window and lockout are over, loading removes the stale entry.
      now += 20 * 60_000;
      const afterExpiry = await PersistentAttemptLimiter.load(options, store);
      expect((await afterExpiry.check('login:a')).blocked).toBe(false);
      expect(await store.list()).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('clears the stored failures on success and survives a failing store', async () => {
    const db = await openMigratedDatabase(await createTestDb('sqlite'));
    try {
      const store = createRepositories(db).rateLimits;
      const now = () => 1_000_000;
      const limiter = await PersistentAttemptLimiter.load({ now }, store);
      await limiter.recordFailure('k');
      expect(await store.list()).toHaveLength(1);
      await limiter.recordSuccess('k');
      expect(await store.list()).toEqual([]);

      const errors: unknown[] = [];
      const failing: RateLimitStore = {
        ...store,
        upsert: () => Promise.reject(new Error('database down')),
      };
      const fragile = await PersistentAttemptLimiter.load({ now }, failing, (error) => {
        errors.push(error);
      });
      // The limiter still works in memory and reports the write problem.
      expect((await fragile.recordFailure('x')).blocked).toBe(false);
      expect(errors).toHaveLength(1);
    } finally {
      await db.close();
    }
  });
});
