/**
 * Fakes for the tests of the sync modules: a virtual clock with manual timers, and a fake time
 * record server that can fail in scripted ways. Not part of the production bundle: nothing
 * outside tests imports this file.
 */
import { ApiError } from '../../../api';
import type { ClockOffsetSample, TimeRecordUpload, TimeRecordUploadResult } from '../../../api';
import { NETWORK_ERROR } from '../../../api/errors';
import type { SyncApi } from './sync-controller';
import type { SyncEnvironment } from './types';

/** Lets already resolved promises run their continuations. */
export async function settle(rounds = 50): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

/** A real macrotask: for code that waits on fake-indexeddb. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export interface TestEnvironment extends SyncEnvironment {
  readonly wallMs: number;
  readonly monotonicMs: number;
  /** Sets the wall clock without moving the monotonic one (a clock adjustment of the device). */
  setWall(ms: number): void;
  /** Time passes; no timer fires. Used by fakes to simulate latency inside a call. */
  tick(ms: number): void;
  /**
   * Time passes and the timers that fall due fire in order. After each timer, pending promise
   * continuations run, so chains such as "measure, then schedule the next one" proceed.
   */
  advance(ms: number): Promise<void>;
  /** Number of timers waiting. */
  pendingTimers(): number;
  /** Time until the next timer, or undefined. */
  nextTimerIn(): number | undefined;
  /** Changes what the browser reports and fires the `online`/`offline` listeners. */
  setOnline(value: boolean): void;
  /** Fires the listeners of "the page is visible again". */
  wake(): void;
}

export interface TestEnvironmentOptions {
  startWallMs?: number;
  online?: boolean;
  /** Values for `random`. Default: always 0.5, which makes the jitter factor 1. */
  random?: () => number;
}

export function createTestEnvironment(options: TestEnvironmentOptions = {}): TestEnvironment {
  let wallMs = options.startWallMs ?? 1_700_000_000_000;
  let monotonicMs = 0;
  let online = options.online ?? true;
  let nextTimerId = 1;
  let nextRecord = 1;
  const timers = new Map<number, { due: number; callback: () => void; order: number }>();
  const onlineListeners = new Set<() => void>();
  const wakeListeners = new Set<() => void>();
  let order = 0;

  const earliest = () => {
    let best: { id: number; due: number; order: number } | undefined;
    for (const [id, timer] of timers) {
      if (
        best === undefined ||
        timer.due < best.due ||
        (timer.due === best.due && timer.order < best.order)
      ) {
        best = { id, due: timer.due, order: timer.order };
      }
    }
    return best;
  };

  const env: TestEnvironment = {
    now: () => wallMs,
    monotonicNow: () => monotonicMs,
    get wallMs() {
      return wallMs;
    },
    get monotonicMs() {
      return monotonicMs;
    },
    timers: {
      setTimeout(callback, delayMs) {
        const id = nextTimerId;
        nextTimerId += 1;
        order += 1;
        timers.set(id, { due: monotonicMs + Math.max(0, delayMs), callback, order });
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    online: {
      isOnline: () => online,
      subscribe(listener) {
        onlineListeners.add(listener);
        return () => {
          onlineListeners.delete(listener);
        };
      },
    },
    onWake(listener) {
      wakeListeners.add(listener);
      return () => {
        wakeListeners.delete(listener);
      };
    },
    newId: () => {
      const id = `rec-${String(nextRecord).padStart(5, '0')}`;
      nextRecord += 1;
      return id;
    },
    random: options.random ?? (() => 0.5),
    setWall(ms) {
      wallMs = ms;
    },
    tick(ms) {
      wallMs += ms;
      monotonicMs += ms;
    },
    async advance(ms) {
      // Work that was started before (a request answered, a run that schedules a retry) must
      // have scheduled its timers before time moves on.
      await settle();
      const target = monotonicMs + ms;
      for (;;) {
        const next = earliest();
        if (next === undefined || next.due > target) break;
        const timer = timers.get(next.id);
        timers.delete(next.id);
        env.tick(Math.max(0, next.due - monotonicMs));
        timer?.callback();
        await settle();
      }
      // A fake that ticks time itself (latency inside a call) may already be past the target.
      env.tick(Math.max(0, target - monotonicMs));
      await settle();
    },
    pendingTimers: () => timers.size,
    nextTimerIn() {
      const next = earliest();
      return next === undefined ? undefined : Math.max(0, next.due - monotonicMs);
    },
    setOnline(value) {
      online = value;
      for (const listener of [...onlineListeners]) listener();
    },
    wake() {
      for (const listener of [...wakeListeners]) listener();
    },
  };
  return env;
}

/** How the fake server answers one upload request. */
export type UploadOutcome =
  /** Stores the records and answers. */
  | 'ok'
  /** No answer; nothing stored (the request never arrived). */
  | 'network'
  /** Stores the records, but the answer is lost: the client sees a network error. */
  | 'lost-response'
  /** Never answers until the client cancels the request. */
  | 'hang'
  /** Stores the records, but leaves the listed record identifiers out of the answer. */
  | { omitFromAnswer: readonly string[] }
  /** Stores the records, but leaves the record at this position (modulo the size) out of the answer. */
  | { omitIndex: number }
  /** An HTTP error; nothing stored. */
  | { status: number; code?: string; retryAfterSeconds?: number }
  /** Rejects the batch with 400 when it contains this identifier; nothing stored. */
  | { rejectIdentifier: string };

export interface UploadRequest {
  identifiers: string[];
  outcome: string;
  /** Identifiers the client got an acknowledging answer for (empty when the answer was lost). */
  answered: string[];
}

export interface FakeServerOptions {
  env: TestEnvironment;
  /** Server clock minus device clock. Default 0. */
  serverOffsetMs?: number;
  /** Network time to the server and back, per direction. Default 5 ms. */
  latencyMs?: number;
}

/**
 * A fake of `POST /time-records` and `POST /clock-offset`. Stores records once per identifier
 * like the real server and logs every request, so tests can check order and idempotency.
 */
export class FakeServer implements SyncApi {
  /** Records by identifier, as stored. */
  readonly stored = new Map<string, TimeRecordUpload>();
  /** Identifiers in the order the server stored them first. */
  readonly storedOrder: string[] = [];
  /** Every upload request, in order. */
  readonly requests: UploadRequest[] = [];
  clockRequests = 0;
  /** Outcomes of the next upload requests; afterwards `defaultOutcome` applies. */
  readonly script: UploadOutcome[] = [];
  defaultOutcome: UploadOutcome = 'ok';
  /** Outcomes of the next clock-offset requests ('ok', or an error). */
  readonly clockScript: ('ok' | 'network' | { status: number })[] = [];
  serverOffsetMs: number;
  latencyMs: number;
  /** Extra time between receiving and sending a clock-offset answer. */
  processingMs = 0;

  constructor(private readonly options: FakeServerOptions) {
    this.serverOffsetMs = options.serverOffsetMs ?? 0;
    this.latencyMs = options.latencyMs ?? 5;
  }

  /** All identifiers of all requests, flattened. */
  get uploadedIdentifiers(): string[] {
    return this.requests.flatMap((r) => r.identifiers);
  }

  private noAnswer(): ApiError {
    return new ApiError(0, NETWORK_ERROR, 'The server cannot be reached.');
  }

  private store(records: readonly TimeRecordUpload[]): TimeRecordUploadResult['results'] {
    return records.map((record) => {
      if (this.stored.has(record.recordIdentifier)) {
        return { recordIdentifier: record.recordIdentifier, status: 'duplicate' as const };
      }
      this.stored.set(record.recordIdentifier, record);
      this.storedOrder.push(record.recordIdentifier);
      return { recordIdentifier: record.recordIdentifier, status: 'stored' as const };
    });
  }

  upload(
    _eventId: string,
    records: readonly TimeRecordUpload[],
    signal?: AbortSignal,
  ): Promise<TimeRecordUploadResult> {
    const outcome = this.script.shift() ?? this.defaultOutcome;
    const label =
      typeof outcome === 'string'
        ? outcome
        : 'status' in outcome
          ? `status ${outcome.status}`
          : 'omitFromAnswer' in outcome || 'omitIndex' in outcome
            ? 'omit'
            : 'rejectIdentifier';
    const request: UploadRequest = {
      identifiers: records.map((r) => r.recordIdentifier),
      outcome: label,
      answered: [],
    };
    this.requests.push(request);

    const answer = (results: TimeRecordUploadResult['results']): TimeRecordUploadResult => {
      request.answered = results.map((r) => r.recordIdentifier);
      return {
        stored: results.filter((r) => r.status === 'stored').length,
        duplicates: results.filter((r) => r.status === 'duplicate').length,
        discarded: 0,
        results,
      };
    };

    if (outcome === 'network') return Promise.reject(this.noAnswer());
    if (outcome === 'lost-response') {
      this.store(records);
      return Promise.reject(this.noAnswer());
    }
    if (outcome === 'hang') {
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }
    if (outcome === 'ok') return Promise.resolve(answer(this.store(records)));
    if ('omitFromAnswer' in outcome) {
      const results = this.store(records).filter(
        (r) => !outcome.omitFromAnswer.includes(r.recordIdentifier),
      );
      return Promise.resolve(answer(results));
    }
    if ('omitIndex' in outcome) {
      const skipped = records[outcome.omitIndex % Math.max(1, records.length)]?.recordIdentifier;
      const results = this.store(records).filter((r) => r.recordIdentifier !== skipped);
      return Promise.resolve(answer(results));
    }
    if ('rejectIdentifier' in outcome) {
      if (records.some((r) => r.recordIdentifier === outcome.rejectIdentifier)) {
        return Promise.reject(
          new ApiError(400, 'validation_failed', 'Invalid record.', [], {
            error: 'validation_failed',
          }),
        );
      }
      return Promise.resolve(answer(this.store(records)));
    }
    return Promise.reject(
      new ApiError(
        outcome.status,
        outcome.code ?? (outcome.status === 401 ? 'unauthorized' : 'error'),
        `HTTP ${outcome.status}`,
        [],
        {},
        outcome.retryAfterSeconds,
      ),
    );
  }

  clockOffset(): Promise<ClockOffsetSample> {
    this.clockRequests += 1;
    const outcome = this.clockScript.shift() ?? 'ok';
    const { env } = this.options;
    env.tick(this.latencyMs);
    if (outcome === 'network') {
      env.tick(this.latencyMs);
      return Promise.reject(this.noAnswer());
    }
    if (outcome !== 'ok') {
      env.tick(this.latencyMs);
      return Promise.reject(new ApiError(outcome.status, 'error', `HTTP ${outcome.status}`));
    }
    const serverReceivedMs = env.wallMs + this.serverOffsetMs;
    env.tick(this.processingMs);
    const serverSentMs = env.wallMs + this.serverOffsetMs;
    env.tick(this.latencyMs);
    return Promise.resolve({ serverReceivedMs, serverSentMs });
  }
}
