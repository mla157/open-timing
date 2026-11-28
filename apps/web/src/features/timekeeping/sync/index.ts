/**
 * Offline queue, clock synchronization and station of the timekeeping view.
 * The page uses `useSync`; the rest is the framework-free core it is built on.
 */
export { backoffDelayMs, type BackoffOptions } from './backoff';
export {
  createClockSync,
  DEFAULT_MEASURE_INTERVAL_MS,
  MAX_MEASURE_INTERVAL_MS,
  type ClockAttempt,
  type ClockOffsetApi,
  type ClockSync,
  type ClockSyncFailure,
  type ClockSyncOptions,
  type ClockSyncState,
} from './clock-sync-client';
export { browserEnvironment, createTimers } from './environment';
export { newRecordIdentifier, newUuid } from './ids';
export {
  IndexedDbSyncStorage,
  isIndexedDbAvailable,
  openIndexedDbStorage,
  type IndexedDbOptions,
} from './indexeddb-storage';
export {
  acknowledgedPrefix,
  createOfflineQueue,
  InvalidRecordError,
  toUpload,
  type OfflineQueue,
  type OfflineQueueOptions,
  type UploadApi,
} from './offline-queue';
export {
  InvalidStationNameError,
  loadStation,
  needsStationName,
  saveStationName,
  STATION_NAME_MAX_LENGTH,
  validateStationName,
  type StationNameProblem,
} from './station';
export { MemorySyncStorage, type SyncStorage } from './storage';
export {
  createSyncController,
  type SyncApi,
  type SyncController,
  type SyncControllerOptions,
} from './sync-controller';
export type {
  NewQueuedRecord,
  OnlineSource,
  QueueError,
  QueueErrorKind,
  QueuedRecord,
  QueueScope,
  QueueState,
  RecordInput,
  StationInfo,
  SyncEnvironment,
  Timers,
} from './types';
export { useSync, type SyncStatus, type UseSyncOptions, type UseSyncResult } from './useSync';
