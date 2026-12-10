/**
 * Attempt limiters of the API. The routes use {@link AttemptLimiterLike}, so the in-memory
 * limiter (default) and the table-backed one ({@link PersistentAttemptLimiter}, `RATE_LIMIT_STORE`
 * = database) are interchangeable: a restart no longer resets lockouts (Req 10.5).
 */
import {
  ATTEMPT_LOCKOUT_MS,
  ATTEMPT_WINDOW_MS,
  AttemptLimiter,
  type AttemptLimiterOptions,
  type AttemptStatus,
} from '@open-timing/domain';
import type { RateLimitRow } from '../db/repositories.js';

/** Methods the routes use; both limiters implement it. */
export interface AttemptLimiterLike {
  check(key: string): AttemptStatus | Promise<AttemptStatus>;
  recordFailure(key: string): AttemptStatus | Promise<AttemptStatus>;
  recordSuccess(key: string): void | Promise<void>;
}

/** The part of the rate-limits repository the persistent limiter needs. */
export interface RateLimitStore {
  list(): Promise<RateLimitRow[]>;
  upsert(entry: RateLimitRow): Promise<void>;
  delete(key: string): Promise<void>;
  deleteStale(before: number, now: number): Promise<number>;
}

/** Reports a failed write without letting it break login or registration. */
export type LimiterErrorReporter = (error: unknown) => void;

/**
 * An {@link AttemptLimiter} whose counters are stored in the database. Reads stay in memory
 * (loaded once at startup); every change is written before the call returns, so a restart keeps
 * the lockout. A failed write is reported and the limiter keeps working in memory.
 */
export class PersistentAttemptLimiter implements AttemptLimiterLike {
  private constructor(
    private readonly memory: AttemptLimiter,
    private readonly store: RateLimitStore,
    private readonly now: () => number,
    private readonly onError: LimiterErrorReporter | undefined,
  ) {}

  static async load(
    options: AttemptLimiterOptions,
    store: RateLimitStore,
    onError?: LimiterErrorReporter,
  ): Promise<PersistentAttemptLimiter> {
    const memory = new AttemptLimiter(options);
    const now = options.now();
    const longest = Math.max(
      options.windowMs ?? ATTEMPT_WINDOW_MS,
      options.lockoutMs ?? ATTEMPT_LOCKOUT_MS,
    );
    await store.deleteStale(now - longest, now);
    const rows = await store.list();
    memory.restore(
      rows.map((row) => ({
        key: row.key,
        failures: row.failures,
        ...(row.lockedUntil !== undefined ? { lockedUntil: row.lockedUntil } : {}),
      })),
    );
    return new PersistentAttemptLimiter(memory, store, options.now, onError);
  }

  check(key: string): AttemptStatus {
    return this.memory.check(key);
  }

  async recordFailure(key: string): Promise<AttemptStatus> {
    const status = this.memory.recordFailure(key);
    await this.persist(key);
    return status;
  }

  async recordSuccess(key: string): Promise<void> {
    this.memory.recordSuccess(key);
    await this.persist(key);
  }

  private async persist(key: string): Promise<void> {
    const state = this.memory.stateOf(key);
    try {
      if (state === undefined) {
        await this.store.delete(key);
        return;
      }
      await this.store.upsert({
        key,
        failures: state.failures,
        ...(state.lockedUntil !== undefined ? { lockedUntil: state.lockedUntil } : {}),
        updatedAt: this.now(),
      });
    } catch (error) {
      this.onError?.(error);
    }
  }
}
