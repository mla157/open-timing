/**
 * React binding of the sync modules, for the timekeeping page (task 16.5). Opens the device
 * storage, loads the station of this device for the event, and once the station has a name runs
 * the offline queue and the clock sync.
 *
 *     const sync = useSync({ eventId, syncThresholdMs: event.syncThresholdMs });
 *     if (sync.needsStationName) → show the prompt, call sync.setStationName(name)
 *     sync.record({ type: 'finish', startNumber: 12 })   // stored on the device, uploaded by itself
 *     sync.queue.online / sync.queue.pending / sync.queue.error   // offline indicator, count
 *     sync.clock.warnings / sync.clock.measurement                // sync indicator
 */
import { DEFAULT_SYNC_THRESHOLD_MS, evaluateSyncWarnings } from '@open-timing/domain';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useApi } from '../../../api';
import type { ClockSyncState } from './clock-sync-client';
import { browserEnvironment } from './environment';
import { IndexedDbSyncStorage, isIndexedDbAvailable } from './indexeddb-storage';
import { saveStationName, loadStation } from './station';
import { MemorySyncStorage, type SyncStorage } from './storage';
import { createSyncController, type SyncController } from './sync-controller';
import type { QueuedRecord, QueueState, RecordInput, StationInfo, SyncEnvironment } from './types';

export interface UseSyncOptions {
  eventId: string;
  /** Sync_Threshold of the event (Req 18.10). Default 100 ms. */
  syncThresholdMs?: number | undefined;
  /** Replaces the device storage (tests). It is not closed by the hook. */
  storage?: SyncStorage | undefined;
  /** Replaces clock, timers and network events (tests). */
  environment?: SyncEnvironment | undefined;
}

export type SyncStatus =
  /** Opening the device storage and reading the station. */
  | 'loading'
  /** First use of the event on this device: ask for a station name, then `setStationName`. */
  | 'needs-station'
  /** Records can be made; the queue and the clock sync run. */
  | 'ready';

export interface UseSyncResult {
  status: SyncStatus;
  station: StationInfo | undefined;
  /** `status === 'needs-station'`. Shorthand for the prompt (Req 18.3). */
  needsStationName: boolean;
  /** False when IndexedDB is not available: records are lost when the page is closed. */
  persistent: boolean;
  /**
   * Stores the station name of this device for the event, creating the station identifier on
   * first use. Rejects with `InvalidStationNameError` for an empty or too long name.
   */
  setStationName(name: string): Promise<StationInfo>;
  /** Records a time (rejects before the station is set). See `OfflineQueue.record`. */
  record(input: RecordInput): Promise<QueuedRecord>;
  /** Pending count, online flag, uploading flag and errors. */
  queue: QueueState;
  /** Offset, uncertainty, last success and warnings. */
  clock: ClockSyncState;
  /** Uploads now. */
  flush(): void;
  /** Continues uploads that stopped on 401, 403 or a rejected record. */
  resume(): void;
  /** Measures the clock offset now. */
  measureClockNow(): void;
  /** The records on this device that the server has not acknowledged, oldest first. */
  listPending(limit?: number): Promise<QueuedRecord[]>;
  /** Removes a pending record (undo). False when it was already uploaded or gone. */
  discardPending(recordIdentifier: string): Promise<boolean>;
}

const noop = (): void => undefined;
const unsubscribeNothing = (): (() => void) => noop;

const IDLE_QUEUE: QueueState = {
  pending: 0,
  online: true,
  uploading: false,
  blocked: false,
  error: null,
  nextRetryAtMs: null,
  lastUploadAtMs: null,
};

const idleClock = (syncThresholdMs: number): ClockSyncState => ({
  measurement: null,
  lastSuccessAtMs: null,
  measuring: false,
  failure: null,
  warnings: evaluateSyncWarnings(null, syncThresholdMs),
  syncThresholdMs,
});

type Loaded =
  | { status: 'loading' }
  | {
      status: 'needs-station' | 'ready';
      eventId: string;
      storage: SyncStorage;
      persistent: boolean;
      station: StationInfo | undefined;
    };

const LOADING: Loaded = { status: 'loading' };

export function useSync(options: UseSyncOptions): UseSyncResult {
  const { eventId, storage: injectedStorage } = options;
  const syncThresholdMs = options.syncThresholdMs ?? DEFAULT_SYNC_THRESHOLD_MS;
  const api = useApi();
  const defaultEnvironment = useMemo(() => browserEnvironment(), []);
  const env = options.environment ?? defaultEnvironment;

  const [state, setState] = useState<Loaded>(LOADING);
  // What was loaded for another event does not count (the event changed, the effect below is
  // about to start over).
  const loaded: Loaded = state.status !== 'loading' && state.eventId !== eventId ? LOADING : state;

  const storage = loaded.status === 'loading' ? undefined : loaded.storage;
  const station = loaded.status === 'ready' ? loaded.station : undefined;
  const stationId = station?.stationId;
  const stationName = station?.stationName;
  const timeRecordsApi = api.timeRecords;

  // Runs the queue and the clock sync while the station is known. A renamed station keeps the
  // running controller: only a new station identifier (another event) creates a new one.
  const stationNameRef = useRef(stationName);
  useEffect(() => {
    stationNameRef.current = stationName;
  }, [stationName]);
  const [controller, setController] = useState<SyncController | undefined>(undefined);
  useEffect(() => {
    const name = stationNameRef.current;
    if (storage === undefined || stationId === undefined || name === undefined) {
      setController(undefined);
      return undefined;
    }
    const created = createSyncController({
      eventId,
      station: { stationId, stationName: name },
      storage,
      api: timeRecordsApi,
      env,
    });
    setController(created);
    void created.start();
    return () => {
      created.stop();
      setController(undefined);
    };
  }, [eventId, stationId, storage, timeRecordsApi, env]);

  useEffect(() => {
    if (stationName !== undefined) controller?.setStationName(stationName);
  }, [controller, stationName]);

  useEffect(() => {
    controller?.clock.setSyncThreshold(syncThresholdMs);
  }, [controller, syncThresholdMs]);

  // Opens the storage and reads the station of this device in this event. Declared after the
  // controller effect: on unmount React cleans up in this order, so the controller stops before
  // the storage closes.
  useEffect(() => {
    let cancelled = false;
    let opened: SyncStorage | undefined;
    setState(LOADING);
    void (async () => {
      let device: SyncStorage;
      let persistent = true;
      if (injectedStorage !== undefined) {
        device = injectedStorage;
      } else {
        try {
          if (!isIndexedDbAvailable()) throw new Error('IndexedDB is not available');
          device = await IndexedDbSyncStorage.open();
          opened = device;
        } catch {
          // Private mode of some browsers: work in memory, and tell the page.
          device = new MemorySyncStorage();
          persistent = false;
        }
      }
      const found = await loadStation(device, eventId);
      if (cancelled) {
        opened?.close();
        return;
      }
      setState({
        status: found === undefined ? 'needs-station' : 'ready',
        eventId,
        storage: device,
        persistent,
        station: found,
      });
    })();
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, [eventId, injectedStorage]);

  const queueStore = useMemo(
    () =>
      controller === undefined
        ? { subscribe: unsubscribeNothing, getSnapshot: () => IDLE_QUEUE }
        : { subscribe: controller.queue.subscribe, getSnapshot: controller.queue.getState },
    [controller],
  );
  const queue = useSyncExternalStore(
    queueStore.subscribe,
    queueStore.getSnapshot,
    () => IDLE_QUEUE,
  );

  const idle = useMemo(() => idleClock(syncThresholdMs), [syncThresholdMs]);
  const clockStore = useMemo(
    () =>
      controller === undefined
        ? { subscribe: unsubscribeNothing, getSnapshot: () => idle }
        : { subscribe: controller.clock.subscribe, getSnapshot: controller.clock.getState },
    [controller, idle],
  );
  const clock = useSyncExternalStore(clockStore.subscribe, clockStore.getSnapshot, () => idle);

  const setStationName = useCallback(
    async (name: string): Promise<StationInfo> => {
      if (storage === undefined) throw new Error('The device storage is not open yet.');
      const saved = await saveStationName(storage, eventId, name, env.newId);
      setState((current) =>
        current.status === 'loading' || current.eventId !== eventId
          ? current
          : { ...current, status: 'ready', station: saved },
      );
      return saved;
    },
    [storage, eventId, env],
  );

  const record = useCallback(
    (input: RecordInput): Promise<QueuedRecord> =>
      controller === undefined
        ? Promise.reject(new Error('The station of this device is not set up yet.'))
        : controller.queue.record(input),
    [controller],
  );

  const flush = useCallback(() => {
    void controller?.queue.flush();
  }, [controller]);
  const resume = useCallback(() => {
    void controller?.queue.resume();
  }, [controller]);
  const measureClockNow = useCallback(() => {
    void controller?.clock.measureNow();
  }, [controller]);
  const listPending = useCallback(
    (limit?: number) => controller?.queue.listPending(limit) ?? Promise.resolve([]),
    [controller],
  );
  const discardPending = useCallback(
    (recordIdentifier: string) =>
      controller?.queue.discard(recordIdentifier) ?? Promise.resolve(false),
    [controller],
  );

  // 'ready' only once the controller runs, so `record` never meets a missing controller.
  const status: SyncStatus =
    loaded.status === 'ready' && controller === undefined ? 'loading' : loaded.status;

  return {
    status,
    station,
    needsStationName: loaded.status === 'needs-station',
    persistent: loaded.status === 'loading' ? true : loaded.persistent,
    setStationName,
    record,
    queue,
    clock,
    flush,
    resume,
    measureClockNow,
    listPending,
    discardPending,
  };
}
