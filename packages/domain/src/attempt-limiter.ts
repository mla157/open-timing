/** Sliding-window attempt limiter (Req 8.4, 10.5). Pure; time comes from an injected clock. */

export type Clock = () => number;

/** Default sliding window of a limiter. */
export const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
/** Default lockout duration of a limiter. */
export const ATTEMPT_LOCKOUT_MS = 10 * 60 * 1000;

export interface AttemptLimiterOptions {
  /** Failures strictly above this count within the window trigger a lockout. Default 5. */
  maxFailures?: number;
  /** Sliding window length in ms. Default 10 minutes. */
  windowMs?: number;
  /** Lockout duration in ms. Default 10 minutes. */
  lockoutMs?: number;
  /** Clock returning epoch milliseconds. */
  now: Clock;
}

export interface AttemptStatus {
  blocked: boolean;
  /** Epoch ms at which the block ends; undefined when not blocked. */
  blockedUntil?: number;
}

/** Persistable state of one limiter key. */
export interface AttemptLimiterState {
  key: string;
  /** Timestamps (epoch ms) of the failures still inside the window. */
  failures: number[];
  /** Epoch ms at which an active lockout ends. */
  lockedUntil?: number;
}

export class AttemptLimiter {
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;
  private readonly now: Clock;
  private readonly failures = new Map<string, number[]>();
  private readonly lockedUntil = new Map<string, number>();

  constructor(options: AttemptLimiterOptions) {
    this.maxFailures = options.maxFailures ?? 5;
    this.windowMs = options.windowMs ?? ATTEMPT_WINDOW_MS;
    this.lockoutMs = options.lockoutMs ?? ATTEMPT_LOCKOUT_MS;
    this.now = options.now;
  }

  /** Whether attempts for `key` (account or client address) are currently rejected. */
  check(key: string): AttemptStatus {
    const until = this.lockedUntil.get(key);
    if (until === undefined) return { blocked: false };
    if (this.now() < until) return { blocked: true, blockedUntil: until };
    this.lockedUntil.delete(key);
    return { blocked: false };
  }

  /** Records a failed attempt; returns the status after recording. */
  recordFailure(key: string): AttemptStatus {
    const current = this.check(key);
    if (current.blocked) return current;

    const now = this.now();
    const recent = (this.failures.get(key) ?? []).filter((t) => t > now - this.windowMs);
    recent.push(now);

    if (recent.length > this.maxFailures) {
      const until = now + this.lockoutMs;
      this.lockedUntil.set(key, until);
      this.failures.delete(key);
      return { blocked: true, blockedUntil: until };
    }
    this.failures.set(key, recent);
    return { blocked: false };
  }

  /** Clears failure history (e.g. after a successful login). Does not lift an active lockout. */
  recordSuccess(key: string): void {
    this.failures.delete(key);
  }

  /** The state of one key, for storing it. Undefined when nothing is recorded for it. */
  stateOf(key: string): AttemptLimiterState | undefined {
    const failures = this.failures.get(key) ?? [];
    const lockedUntil = this.lockedUntil.get(key);
    if (failures.length === 0 && lockedUntil === undefined) return undefined;
    return {
      key,
      failures: [...failures],
      ...(lockedUntil !== undefined ? { lockedUntil } : {}),
    };
  }

  /** Replaces the recorded state, e.g. with what was stored before a restart. */
  restore(states: Iterable<AttemptLimiterState>): void {
    this.failures.clear();
    this.lockedUntil.clear();
    for (const state of states) {
      if (state.failures.length > 0) this.failures.set(state.key, [...state.failures]);
      if (state.lockedUntil !== undefined) this.lockedUntil.set(state.key, state.lockedUntil);
    }
  }
}
