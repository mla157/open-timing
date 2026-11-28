/**
 * Puts the offline queue and the clock sync of one event and station together:
 *
 * - new records take the offset of the latest successful clock measurement (Req 18.5, 18.14);
 * - every clock measurement tells the queue whether the server can be reached, so the offline
 *   indicator also notices a lost connection while nothing is being uploaded (Req 6.4), and a
 *   stopped upload (401/403) continues once a measurement works again;
 * - the browser's `online` event and a page that becomes visible again trigger a measurement
 *   and an upload at once, because timers of a hidden page do not run on time.
 */
import { createClockSync, type ClockOffsetApi, type ClockSync } from './clock-sync-client';
import { createOfflineQueue, type OfflineQueue, type UploadApi } from './offline-queue';
import type { BackoffOptions } from './backoff';
import type { SyncStorage } from './storage';
import type { StationInfo, SyncEnvironment } from './types';

export type SyncApi = UploadApi & ClockOffsetApi;

export interface SyncControllerOptions {
  eventId: string;
  station: StationInfo;
  storage: SyncStorage;
  /** `api.timeRecords` of the app. */
  api: SyncApi;
  env: SyncEnvironment;
  /** Sync_Threshold of the event (Req 18.10). Default 100 ms. */
  syncThresholdMs?: number;
  /** Milliseconds between clock measurements, at most 60000. Default 30000. */
  clockIntervalMs?: number;
  batchSize?: number;
  backoff?: BackoffOptions;
  uploadTimeoutMs?: number;
}

export interface SyncController {
  readonly eventId: string;
  readonly station: StationInfo;
  readonly queue: OfflineQueue;
  readonly clock: ClockSync;
  /** New records carry the new station name (the station identifier stays). */
  setStationName(stationName: string): void;
  /** Starts the clock measurements and the upload of what is queued. */
  start(): Promise<void>;
  /** Stops both. Stored records stay; the next `start` (also in a later session) uploads them. */
  stop(): void;
}

export function createSyncController(options: SyncControllerOptions): SyncController {
  const { eventId, station, env } = options;

  const clock: ClockSync = createClockSync({
    eventId,
    api: options.api,
    env,
    ...(options.syncThresholdMs !== undefined ? { syncThresholdMs: options.syncThresholdMs } : {}),
    ...(options.clockIntervalMs !== undefined ? { intervalMs: options.clockIntervalMs } : {}),
    onAttempt(attempt) {
      if (attempt.ok) {
        queue.reportConnectivity(true);
        const kind = queue.getState().error?.kind;
        // The clock endpoint needs the same right as the upload: the cause of the stop is gone.
        if (kind === 'unauthorized' || kind === 'forbidden') void queue.resume();
      } else {
        // An HTTP error answer (4xx, 5xx) proves that the server is there. No answer at all,
        // a timeout, or a page that is not the API (status below 400) does not.
        queue.reportConnectivity(attempt.failure.status >= 400);
      }
    },
  });

  const queue: OfflineQueue = createOfflineQueue({
    eventId,
    station,
    storage: options.storage,
    api: options.api,
    env,
    currentMeasurement: clock.current,
    ...(options.batchSize !== undefined ? { batchSize: options.batchSize } : {}),
    ...(options.backoff !== undefined ? { backoff: options.backoff } : {}),
    ...(options.uploadTimeoutMs !== undefined ? { uploadTimeoutMs: options.uploadTimeoutMs } : {}),
  });

  let unsubscribe: (() => void)[] = [];

  return {
    eventId,
    station,
    queue,
    clock,
    setStationName: (stationName) => {
      queue.setStationName(stationName);
    },
    async start() {
      if (unsubscribe.length === 0) {
        unsubscribe = [
          env.online.subscribe(() => {
            if (env.online.isOnline()) void clock.measureNow();
          }),
          env.onWake(() => {
            void clock.measureNow();
            void queue.flush();
          }),
        ];
      }
      clock.start();
      await queue.start();
    },
    stop() {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      clock.stop();
      queue.stop();
    },
  };
}
