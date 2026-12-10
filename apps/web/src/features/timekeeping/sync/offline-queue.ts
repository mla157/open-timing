/**
 * The offline queue of the timekeeping view (Req 6.4-6.6, 18.5, 18.11, 18.14).
 *
 * Every record is written to the device storage first, with a `recordIdentifier`, the device time
 * of the tap and the clock offset in use at that moment. A single upload loop sends the stored
 * records to `POST /api/events/:eventId/time-records` in recording order (ascending sequence
 * number, never the device time, which can jump) and removes a record only after the server
 * acknowledged it. A record counts as acknowledged when the server answers `stored`,
 * `duplicate` or `discarded` for its identifier; `duplicate` is what a repeated upload gets after
 * a lost response, so a retry is always safe (Req 18.12, 18.13).
 *
 * Order: a batch is a prefix of the queue and acknowledgements are taken from the front only.
 * When the server leaves a record without an answer, that record and everything behind it stay
 * queued and are sent again, so a later record is never acknowledged before an earlier one.
 *
 * Failures: no answer, timeouts, 5xx, 408 and 429 retry with exponential backoff (and at once
 * when the browser reports that the network is back). 401 and 403 stop the uploads and are
 * reported in `state.error`; `resume()` continues after the cause is fixed (login, grant). Any
 * other 4xx isolates the offending record by sending one record at a time, then stops with kind
 * `rejected`. Stopping keeps the data: nothing is ever dropped without an acknowledgement.
 */
import { resolveClockCorrection, type ClockMeasurement } from '@open-timing/domain';
import { isApiError, type TimeRecordUpload, type TimeRecordUploadResult } from '../../../api';
import { backoffDelayMs, type BackoffOptions } from './backoff';
import type { SyncStorage } from './storage';
import { createStore } from './store';
import {
  BLOCKING_ERROR_KINDS,
  type NewQueuedRecord,
  type QueueError,
  type QueuedRecord,
  type QueueErrorKind,
  type QueueScope,
  type QueueState,
  type RecordInput,
  type StationInfo,
  type SyncEnvironment,
} from './types';

/** Records per upload request. The API accepts up to 1000. */
export const DEFAULT_BATCH_SIZE = 100;
export const MAX_BATCH_SIZE = 1000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 20_000;
/** A `Retry-After` of the server is honored up to this long. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;
const MAX_TRANSPONDER_CODE_LENGTH = 100;

/** The one API call the queue needs (`api.timeRecords` has it). */
export interface UploadApi {
  upload(
    eventId: string,
    records: readonly TimeRecordUpload[],
    signal?: AbortSignal,
  ): Promise<TimeRecordUploadResult>;
}

export interface OfflineQueueOptions {
  eventId: string;
  station: StationInfo;
  storage: SyncStorage;
  api: UploadApi;
  env: SyncEnvironment;
  /** The measurement to apply to a new record, or null for offset 0 and "uncorrected". */
  currentMeasurement: () => ClockMeasurement | null;
  /** Records per request, 1 to 1000. Default 100. */
  batchSize?: number;
  backoff?: BackoffOptions;
  /** A request that takes longer is cancelled and retried. Default 20 seconds. */
  uploadTimeoutMs?: number;
}

export interface OfflineQueue {
  getState(): QueueState;
  subscribe(listener: () => void): () => void;
  /**
   * Counts the stored records, listens to the network events and starts uploading what is
   * left from an earlier session. Resolves when the count is known; the upload continues.
   */
  start(): Promise<void>;
  /** Stops listening, cancels the retry timer and a request in flight. The queue stays stored. */
  stop(): void;
  /** New records carry this station name (the station was renamed). Queued ones keep theirs. */
  setStationName(stationName: string): void;
  /**
   * Records a time. The device time and the clock offset are read when this is called, before
   * anything is awaited; the promise resolves once the record is stored on the device. The
   * upload starts by itself.
   * @throws InvalidRecordError for an invalid start number or transponder code
   */
  record(input: RecordInput): Promise<QueuedRecord>;
  /** Uploads now, skipping a pending retry delay. Resolves when this run ended. */
  flush(): Promise<void>;
  /** Clears a stop (401, 403, rejected record) and uploads. */
  resume(): Promise<void>;
  /** Tells the queue whether the server could be reached (the clock sync calls it). */
  reportConnectivity(reachable: boolean): void;
  /** The oldest `limit` records that are not acknowledged yet, in recording order. */
  listPending(limit?: number): Promise<QueuedRecord[]>;
  /**
   * Removes a record that the server has not acknowledged yet (undo of the last record).
   * Resolves false when the record is no longer in the queue (already uploaded, for example).
   */
  discard(recordIdentifier: string): Promise<boolean>;
  /** Resolves when no upload run is in progress (waiting retries do not count). */
  idle(): Promise<void>;
}

export class InvalidRecordError extends Error {
  override readonly name = 'InvalidRecordError';
  constructor(
    readonly field: 'startNumber' | 'transponderCode',
    message: string,
  ) {
    super(message);
  }
}

/** The request body item of a queued record. Offset 0 + `uncorrected` when never measured. */
export function toUpload(record: QueuedRecord): TimeRecordUpload {
  return {
    recordIdentifier: record.recordIdentifier,
    type: record.type,
    source: record.source,
    deviceTapMs: record.deviceTapMs,
    appliedOffsetMs: record.appliedOffsetMs,
    uncorrected: record.uncorrected,
    stationId: record.stationId,
    stationName: record.stationName,
    ...(record.offsetUncertaintyMs !== undefined
      ? { offsetUncertaintyMs: record.offsetUncertaintyMs }
      : {}),
    ...(record.startNumber !== undefined ? { startNumber: record.startNumber } : {}),
    ...(record.transponderCode !== undefined ? { transponderCode: record.transponderCode } : {}),
  };
}

const ACKNOWLEDGED = new Set(['stored', 'duplicate', 'discarded']);

/**
 * How many records at the front of `batch` the server acknowledged. Counts up to the first
 * record without an acknowledging answer, so the queue never skips an unacknowledged record.
 */
export function acknowledgedPrefix(
  batch: readonly QueuedRecord[],
  result: TimeRecordUploadResult | undefined,
): number {
  const status = new Map<string, string>();
  for (const item of result?.results ?? []) status.set(item.recordIdentifier, item.status);
  let count = 0;
  for (const record of batch) {
    if (!ACKNOWLEDGED.has(status.get(record.recordIdentifier) ?? '')) break;
    count += 1;
  }
  return count;
}

function checkInput(input: RecordInput): { startNumber?: number; transponderCode?: string } {
  const out: { startNumber?: number; transponderCode?: string } = {};
  if (input.startNumber !== undefined) {
    if (!Number.isSafeInteger(input.startNumber) || input.startNumber < 1) {
      throw new InvalidRecordError('startNumber', 'The start number must be a positive integer.');
    }
    out.startNumber = input.startNumber;
  }
  if (input.transponderCode !== undefined) {
    const code = input.transponderCode.trim();
    if (code === '' || code.length > MAX_TRANSPONDER_CODE_LENGTH) {
      throw new InvalidRecordError(
        'transponderCode',
        `The transponder code must have 1 to ${MAX_TRANSPONDER_CODE_LENGTH} characters.`,
      );
    }
    out.transponderCode = code;
  }
  return out;
}

export function createOfflineQueue(options: OfflineQueueOptions): OfflineQueue {
  const { eventId, station, storage, api, env } = options;
  const scope: QueueScope = { eventId, stationId: station.stationId };
  const baseBatchSize = Math.min(
    MAX_BATCH_SIZE,
    Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE),
  );
  const uploadTimeoutMs = options.uploadTimeoutMs ?? DEFAULT_UPLOAD_TIMEOUT_MS;

  /** What the last evidence says about the network; the browser's flag counts when there is none. */
  let evidence: 'reachable' | 'unreachable' | undefined;
  const computeOnline = (): boolean =>
    evidence === undefined ? env.online.isOnline() : evidence === 'reachable';

  const store = createStore<QueueState>({
    pending: 0,
    online: env.online.isOnline(),
    uploading: false,
    blocked: false,
    error: null,
    nextRetryAtMs: null,
    lastUploadAtMs: null,
  });

  let stationName = station.stationName;
  let stopped = false;
  let batchSize = baseBatchSize;
  let failedAttempts = 0;
  /** Counts the calls of `resume()`. */
  let resumeEpoch = 0;
  let retryTimer: number | undefined;
  let runPromise: Promise<void> | undefined;
  let rerun = false;
  let abort: AbortController | undefined;
  let unsubscribeOnline: (() => void) | undefined;
  /** Serializes appends, so the sequence numbers follow the order of the `record` calls. */
  let appendChain: Promise<unknown> = Promise.resolve();

  const setEvidence = (value: 'reachable' | 'unreachable' | undefined): void => {
    evidence = value;
    store.set({ online: computeOnline() });
  };

  async function refreshPending(): Promise<void> {
    try {
      store.set({ pending: await storage.count(scope) });
    } catch {
      // The count is informational; the next change tries again.
    }
  }

  function clearRetry(): void {
    if (retryTimer !== undefined) env.timers.clearTimeout(retryTimer);
    retryTimer = undefined;
    store.set({ nextRetryAtMs: null });
  }

  /** Records the failure and schedules the next attempt with backoff. Returns false (stop the run). */
  function retryLater(error: QueueError, retryAfterSeconds?: number): false {
    if (stopped) return false;
    let delay = backoffDelayMs(failedAttempts, options.backoff, env.random);
    if (retryAfterSeconds !== undefined) {
      delay = Math.max(delay, Math.min(MAX_RETRY_AFTER_MS, retryAfterSeconds * 1000));
    }
    failedAttempts += 1;
    if (retryTimer !== undefined) env.timers.clearTimeout(retryTimer);
    retryTimer = env.timers.setTimeout(() => {
      retryTimer = undefined;
      store.set({ nextRetryAtMs: null });
      void flush();
    }, delay);
    store.set({ error, nextRetryAtMs: env.now() + delay });
    return false;
  }

  /** Stops the uploads until `resume()`. Returns false (stop the run). */
  function block(error: QueueError): false {
    if (retryTimer !== undefined) env.timers.clearTimeout(retryTimer);
    retryTimer = undefined;
    setEvidence('reachable');
    store.set({ blocked: true, error, nextRetryAtMs: null });
    return false;
  }

  /**
   * Decides what a failed request means. Returns true to go on with the loop at once.
   * `epoch` is the value of `resumeEpoch` when the request started.
   */
  function handleUploadError(
    error: unknown,
    batch: readonly QueuedRecord[],
    epoch: number,
  ): boolean {
    if (stopped) return false;
    // `resume()` was called while this request was in flight: its refusal predates the fix
    // (a new login, a grant) and must not stop the uploads again. Send the batch once more.
    const stale = epoch !== resumeEpoch;
    if (!isApiError(error)) {
      // Cancelled by the timeout, or something else that gave no answer.
      setEvidence('unreachable');
      return retryLater({
        kind: 'network',
        status: 0,
        code:
          (error as { name?: unknown } | null)?.name === 'AbortError' ? 'timeout' : 'network_error',
        message: error instanceof Error ? error.message : 'The upload failed.',
      });
    }
    const { status, code, message } = error;
    const describe = (kind: QueueErrorKind, recordIdentifier?: string): QueueError => ({
      kind,
      status,
      code,
      message,
      ...(recordIdentifier !== undefined ? { recordIdentifier } : {}),
    });
    if (status === 401) return stale || block(describe('unauthorized'));
    if (status === 403) return stale || block(describe('forbidden'));
    if (status >= 500 || status === 408 || status === 429) {
      setEvidence('reachable');
      return retryLater(describe('server'), error.retryAfterSeconds);
    }
    if (status >= 400) {
      // The server refuses the batch. Find the record by sending one record at a time.
      setEvidence('reachable');
      if (batch.length > 1) {
        batchSize = 1;
        return true;
      }
      return stale || block(describe('rejected', batch[0]?.recordIdentifier));
    }
    // Status 0 (no answer) or a 2xx/3xx that is not the API (captive portal, proxy page).
    setEvidence('unreachable');
    return retryLater(describe('network'));
  }

  /** Sends the batch. Returns true when the loop may continue with the next batch. */
  async function uploadBatch(batch: readonly QueuedRecord[]): Promise<boolean> {
    const controller = new AbortController();
    abort = controller;
    const epoch = resumeEpoch;
    const timeout = env.timers.setTimeout(() => {
      controller.abort();
    }, uploadTimeoutMs);
    let result: TimeRecordUploadResult;
    try {
      result = await api.upload(eventId, batch.map(toUpload), controller.signal);
    } catch (error) {
      return handleUploadError(error, batch, epoch);
    } finally {
      env.timers.clearTimeout(timeout);
      if (abort === controller) abort = undefined;
    }

    setEvidence('reachable');
    const acknowledged = acknowledgedPrefix(batch, result);
    if (acknowledged > 0) {
      try {
        await storage.remove(batch.slice(0, acknowledged).map((r) => r.sequence));
      } catch (error) {
        // The server has the records. Sending them again gets `duplicate`, which is safe.
        return retryLater({
          kind: 'storage',
          status: 0,
          code: 'storage_error',
          message: error instanceof Error ? error.message : 'The device storage failed.',
        });
      }
      await refreshPending();
      store.set({ lastUploadAtMs: env.now() });
    }
    if (acknowledged < batch.length) {
      return retryLater({
        kind: 'server',
        status: 200,
        code: 'incomplete_response',
        message: 'The server did not acknowledge every record of the upload.',
      });
    }
    failedAttempts = 0;
    store.set({ error: null, nextRetryAtMs: null });
    return true;
  }

  /** Uploads batch after batch until the queue is empty or a failure stops the run. */
  async function drain(): Promise<void> {
    store.set({ uploading: true });
    try {
      for (;;) {
        if (stopped) return;
        const batch = await storage.peek(scope, batchSize);
        if (batch.length === 0) {
          // Everything is acknowledged.
          batchSize = baseBatchSize;
          failedAttempts = 0;
          store.set({ error: null, nextRetryAtMs: null });
          return;
        }
        if (!(await uploadBatch(batch))) return;
      }
    } catch (error) {
      // The storage could not be read.
      retryLater({
        kind: 'storage',
        status: 0,
        code: 'storage_error',
        message: error instanceof Error ? error.message : 'The device storage failed.',
      });
    } finally {
      store.set({ uploading: false });
      await refreshPending();
    }
  }

  /**
   * One run: `drain`, and again when something asked for an upload while it was running (a
   * record arrived after the last look at the storage, or `flush` was called). A run that ended
   * with a failure waits for its retry timer instead.
   */
  function startRun(): Promise<void> {
    const run: Promise<void> = (async () => {
      do {
        rerun = false;
        await drain();
      } while (rerun && retryTimer === undefined && !store.get().blocked && !stopped);
    })().finally(() => {
      if (runPromise === run) runPromise = undefined;
    });
    return run;
  }

  function flush(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (store.get().blocked) return runPromise ?? Promise.resolve();
    // An explicit flush does not wait for the backoff.
    if (retryTimer !== undefined) clearRetry();
    if (runPromise !== undefined) {
      rerun = true;
      return runPromise;
    }
    runPromise = startRun();
    return runPromise;
  }

  function appendInOrder(entry: NewQueuedRecord): Promise<QueuedRecord> {
    const run = appendChain.then(() => storage.append(entry));
    appendChain = run.catch(() => undefined);
    return run;
  }

  const onBrowserNetworkChange = (): void => {
    // Fresher than anything we saw before.
    setEvidence(undefined);
    if (env.online.isOnline()) void flush();
  };

  return {
    getState: store.get,
    subscribe: store.subscribe,

    async start() {
      stopped = false;
      unsubscribeOnline ??= env.online.subscribe(onBrowserNetworkChange);
      await refreshPending();
      void flush();
    },

    stop() {
      stopped = true;
      unsubscribeOnline?.();
      unsubscribeOnline = undefined;
      if (retryTimer !== undefined) env.timers.clearTimeout(retryTimer);
      retryTimer = undefined;
      abort?.abort();
      store.set({ nextRetryAtMs: null });
    },

    setStationName(name) {
      stationName = name;
    },

    async record(input) {
      // Everything that defines the time of the record is read here, synchronously, before the
      // first await: the tap, the offset in use and whether the device is online.
      const fields = checkInput(input);
      const deviceTapMs = Math.round(env.now());
      const correction = resolveClockCorrection(options.currentMeasurement());
      const source =
        input.source ??
        (!store.get().online
          ? 'offline'
          : fields.transponderCode !== undefined
            ? 'transponder'
            : 'online');
      const entry: NewQueuedRecord = {
        eventId,
        stationId: station.stationId,
        stationName,
        recordIdentifier: env.newId(),
        type: input.type,
        source,
        deviceTapMs,
        appliedOffsetMs: correction.appliedOffsetMs,
        uncorrected: correction.uncorrected,
        ...(correction.offsetUncertaintyMs !== undefined
          ? { offsetUncertaintyMs: correction.offsetUncertaintyMs }
          : {}),
        ...fields,
      };
      const stored = await appendInOrder(entry);
      await refreshPending();
      // A running upload looks at the storage again; a waiting retry keeps its delay and takes
      // the new record along.
      if (runPromise !== undefined) rerun = true;
      else if (retryTimer === undefined) void flush();
      return stored;
    },

    flush,

    async resume() {
      resumeEpoch += 1;
      batchSize = baseBatchSize;
      failedAttempts = 0;
      const { error } = store.get();
      store.set({
        blocked: false,
        error: error !== null && BLOCKING_ERROR_KINDS.includes(error.kind) ? null : error,
      });
      await flush();
    },

    reportConnectivity(reachable) {
      setEvidence(reachable ? 'reachable' : 'unreachable');
      if (reachable && retryTimer !== undefined && store.get().error?.kind === 'network') {
        void flush();
      }
    },

    listPending: (limit = 100) => storage.peek(scope, limit),

    async discard(recordIdentifier) {
      // Read the whole queue of the scope: the record can be anywhere in it, not only at the front.
      const records = await storage.peek(scope, Number.MAX_SAFE_INTEGER);
      const found = records.find((record) => record.recordIdentifier === recordIdentifier);
      if (found === undefined) return false;
      await storage.remove([found.sequence]);
      await refreshPending();
      return true;
    },

    async idle() {
      while (runPromise !== undefined) await runPromise;
    },
  };
}
