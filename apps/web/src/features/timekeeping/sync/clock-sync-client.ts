/**
 * Clock synchronization of the device with the server (Req 18.4, 18.7-18.10).
 *
 * One measurement is one round trip to `POST /api/events/:eventId/clock-offset`. The four
 * timestamps (device send, server receive, server send, device receive) go to the domain
 * function `computeClockMeasurement`, which returns the offset (server minus device clock) and
 * the uncertainty (half the network round trip). A measurement starts when the sync starts and
 * then at most every 60 seconds. The latest successful measurement is the one applied to new
 * records (Req 18.5, "most recently measured"). A failed measurement changes nothing: the
 * previous offset stays until a later measurement succeeds.
 */
import {
  computeClockMeasurement,
  DEFAULT_SYNC_THRESHOLD_MS,
  evaluateSyncWarnings,
  type ClockMeasurement,
  type SyncWarning,
} from '@open-timing/domain';
import { isApiError, type ClockOffsetSample } from '../../../api';
import { backoffDelayMs, type BackoffOptions } from './backoff';
import { createStore } from './store';
import type { SyncEnvironment } from './types';

/** Req 18.4: the interval between two measurements is at most 60 seconds. */
export const MAX_MEASURE_INTERVAL_MS = 60_000;
/**
 * Default interval. Half the maximum, so a throttled timer of a background tab or a slow
 * answer still keeps the pace within the 60 seconds.
 */
export const DEFAULT_MEASURE_INTERVAL_MS = 30_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
/** Retry schedule after a failed measurement, capped by the interval. */
const RETRY_BACKOFF: BackoffOptions = { baseMs: 2000, factor: 2 };

/** The one API call the clock sync needs (`api.timeRecords` has it). */
export interface ClockOffsetApi {
  clockOffset(eventId: string, signal?: AbortSignal): Promise<ClockOffsetSample>;
}

export interface ClockSyncFailure {
  /** HTTP status; 0 when no answer arrived. */
  status: number;
  code: string;
  message: string;
}

export type ClockAttempt =
  { ok: true; measurement: ClockMeasurement } | { ok: false; failure: ClockSyncFailure };

/** Immutable snapshot for the sync indicator of the timekeeping view. */
export interface ClockSyncState {
  /** The latest successful measurement; null until the first one succeeds (Req 18.9). */
  measurement: ClockMeasurement | null;
  /** Device time when the latest measurement succeeded. */
  lastSuccessAtMs: number | null;
  /** A request is in flight. */
  measuring: boolean;
  /** The most recent attempt failed; cleared by the next success. The old offset stays in use. */
  failure: ClockSyncFailure | null;
  /** `evaluateSyncWarnings` of the measurement and threshold (Req 18.7-18.9). */
  warnings: readonly SyncWarning[];
  /** Sync_Threshold in use (Req 18.10). */
  syncThresholdMs: number;
}

export interface ClockSyncOptions {
  eventId: string;
  api: ClockOffsetApi;
  env: SyncEnvironment;
  /** Sync_Threshold of the event. Default 100 ms. */
  syncThresholdMs?: number;
  /** Time between the starts of two measurements, 1 to 60 seconds. Default 30 seconds. */
  intervalMs?: number;
  /** A request that takes longer is cancelled and counts as failed. Default 10 seconds. */
  requestTimeoutMs?: number;
  /** Called after every attempt, for example to learn about connectivity. */
  onAttempt?: (attempt: ClockAttempt) => void;
}

export interface ClockSync {
  getState(): ClockSyncState;
  subscribe(listener: () => void): () => void;
  /** The measurement to apply to a new record, or null (then offset 0 and "uncorrected"). */
  current(): ClockMeasurement | null;
  /** Measures now and schedules the following measurements. Does nothing when started. */
  start(): void;
  /** Cancels the schedule and a request in flight. */
  stop(): void;
  /**
   * Measures now (also when stopped; the schedule continues if started). A call during a
   * measurement returns that one.
   */
  measureNow(): Promise<ClockAttempt>;
  setSyncThreshold(syncThresholdMs: number): void;
}

function toFailure(error: unknown): ClockSyncFailure {
  if (isApiError(error)) {
    return { status: error.status, code: error.code, message: error.message };
  }
  const aborted = (error as { name?: unknown } | null)?.name === 'AbortError';
  return {
    status: 0,
    code: aborted ? 'timeout' : 'network_error',
    message: error instanceof Error ? error.message : 'The measurement failed.',
  };
}

function isUsableSample(sample: unknown): sample is ClockOffsetSample {
  if (typeof sample !== 'object' || sample === null) return false;
  const { serverReceivedMs, serverSentMs } = sample as Partial<ClockOffsetSample>;
  return Number.isFinite(serverReceivedMs) && Number.isFinite(serverSentMs);
}

export function createClockSync(options: ClockSyncOptions): ClockSync {
  const { eventId, api, env } = options;
  const intervalMs = Math.min(
    MAX_MEASURE_INTERVAL_MS,
    Math.max(1, options.intervalMs ?? DEFAULT_MEASURE_INTERVAL_MS),
  );
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  const store = createStore<ClockSyncState>({
    measurement: null,
    lastSuccessAtMs: null,
    measuring: false,
    failure: null,
    warnings: evaluateSyncWarnings(null, options.syncThresholdMs ?? DEFAULT_SYNC_THRESHOLD_MS),
    syncThresholdMs: options.syncThresholdMs ?? DEFAULT_SYNC_THRESHOLD_MS,
  });

  let started = false;
  /** Incremented by start and stop, so an answer that arrives after `stop` is dropped. */
  let generation = 0;
  let timer: number | undefined;
  let inFlight: Promise<ClockAttempt> | undefined;
  let abort: AbortController | undefined;
  let consecutiveFailures = 0;

  function clearTimer(): void {
    if (timer !== undefined) env.timers.clearTimeout(timer);
    timer = undefined;
  }

  function schedule(delayMs: number): void {
    clearTimer();
    if (!started) return;
    timer = env.timers.setTimeout(
      () => {
        timer = undefined;
        void measureNow();
      },
      Math.max(0, delayMs),
    );
  }

  async function measure(): Promise<ClockAttempt> {
    const myGeneration = generation;
    const controller = new AbortController();
    abort = controller;
    const timeout = env.timers.setTimeout(() => {
      controller.abort();
    }, requestTimeoutMs);
    store.set({ measuring: true });

    // The round trip is timed with the monotonic timer: the wall clock may be adjusted while
    // the request is in flight. The device receive time is the send time plus that duration.
    const startedMonotonic = env.monotonicNow();
    const deviceSentMs = env.now();
    let attempt: ClockAttempt;
    try {
      const sample: unknown = await api.clockOffset(eventId, controller.signal);
      const roundTripMs = Math.max(0, env.monotonicNow() - startedMonotonic);
      if (!isUsableSample(sample)) {
        attempt = {
          ok: false,
          failure: {
            status: 200,
            code: 'unexpected_response',
            message: 'The clock-offset answer has no timestamps.',
          },
        };
      } else {
        attempt = {
          ok: true,
          measurement: computeClockMeasurement({
            deviceSentMs,
            serverReceivedMs: sample.serverReceivedMs,
            serverSentMs: sample.serverSentMs,
            deviceReceivedMs: deviceSentMs + roundTripMs,
          }),
        };
      }
    } catch (error) {
      attempt = { ok: false, failure: toFailure(error) };
    } finally {
      env.timers.clearTimeout(timeout);
      if (abort === controller) abort = undefined;
    }

    if (myGeneration !== generation) {
      // Stopped meanwhile: the result no longer matters.
      store.set({ measuring: false });
      return attempt;
    }

    if (attempt.ok) {
      consecutiveFailures = 0;
      store.set({
        measurement: attempt.measurement,
        lastSuccessAtMs: env.now(),
        failure: null,
        warnings: evaluateSyncWarnings(attempt.measurement, store.get().syncThresholdMs),
        measuring: false,
      });
      schedule(intervalMs - (env.monotonicNow() - startedMonotonic));
    } else {
      // The previous measurement stays. Retry sooner than the regular interval.
      store.set({ failure: attempt.failure, measuring: false });
      schedule(
        Math.min(intervalMs, backoffDelayMs(consecutiveFailures, RETRY_BACKOFF, env.random)),
      );
      consecutiveFailures += 1;
    }
    options.onAttempt?.(attempt);
    return attempt;
  }

  function measureNow(): Promise<ClockAttempt> {
    if (inFlight !== undefined) return inFlight;
    clearTimer();
    const run = measure().finally(() => {
      inFlight = undefined;
    });
    inFlight = run;
    return run;
  }

  return {
    getState: store.get,
    subscribe: store.subscribe,
    current: () => store.get().measurement,
    start() {
      if (started) return;
      started = true;
      generation += 1;
      void measureNow();
    },
    stop() {
      started = false;
      generation += 1;
      clearTimer();
      abort?.abort();
    },
    measureNow,
    setSyncThreshold(syncThresholdMs) {
      store.set({
        syncThresholdMs,
        warnings: evaluateSyncWarnings(store.get().measurement, syncThresholdMs),
      });
    },
  };
}
