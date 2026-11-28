/** Sliding-window attempt limiter (Req 8.4, 10.5). Pure; time comes from an injected clock. */

export type Clock = () => number;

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

export class AttemptLimiter {
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;
  private readonly now: Clock;
  private readonly failures = new Map<string, number[]>();
  private readonly lockedUntil = new Map<string, number>();

  constructor(options: AttemptLimiterOptions) {
    this.maxFailures = options.maxFailures ?? 5;
    this.windowMs = options.windowMs ?? 10 * 60 * 1000;
    this.lockoutMs = options.lockoutMs ?? 10 * 60 * 1000;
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
}
