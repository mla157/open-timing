/**
 * Types shared by the offline queue, the clock synchronization and the station storage of the
 * timekeeping view (Req 6.4-6.6, 18.3-18.5, 18.11, 18.14). Nothing in this folder except
 * `useSync.ts` depends on React, so every module runs under test with injected ports.
 */
import type { RecordSource, RecordType } from '../../../api';

// --- environment ports -----------------------------------------------------------------------

/** Opaque id of a scheduled timer. */
export type TimerId = number;

export interface Timers {
  setTimeout(callback: () => void, delayMs: number): TimerId;
  clearTimeout(id: TimerId): void;
}

/** Whether the browser believes it has a network connection, and when that changes. */
export interface OnlineSource {
  isOnline(): boolean;
  /** `listener` runs when the browser fires `online` or `offline`. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/**
 * Everything the sync modules take from the outside world. The production values come from
 * `browserEnvironment()`; tests inject a fake clock, manual timers and so on.
 */
export interface SyncEnvironment {
  /** Wall clock of the device in epoch ms (`Date.now`). The time of a tap is read from it. */
  now: () => number;
  /** Monotonic ms (`performance.now`). Measures the round trip of a clock-offset request. */
  monotonicNow: () => number;
  timers: Timers;
  online: OnlineSource;
  /** `listener` runs when the page becomes visible again (timers sleep while it is hidden). */
  onWake: (listener: () => void) => () => void;
  /** New `recordIdentifier` (Req 18.11). */
  newId: () => string;
  /** Uniform random number in [0, 1) for the backoff jitter. */
  random: () => number;
}

// --- station ---------------------------------------------------------------------------------

/** Station of this device in one event (Req 18.2, 18.3). */
export interface StationInfo {
  stationId: string;
  stationName: string;
}

// --- queue -----------------------------------------------------------------------------------

/** What the timekeeper provides when recording; everything else is captured by the queue. */
export interface RecordInput {
  type: RecordType;
  /** Start number typed by the timekeeper. Without one (and without a code) the record is unassigned. */
  startNumber?: number;
  /** Code read by a transponder reader (Req 17.11). */
  transponderCode?: string;
  /** Overrides the source. Default: `offline` when offline, else `transponder` or `online`. */
  source?: RecordSource;
}

/** A record as created on the device, before the storage gives it a sequence number. */
export interface NewQueuedRecord {
  eventId: string;
  stationId: string;
  stationName: string;
  /** Generated at the moment of recording; the server stores a record once per identifier. */
  recordIdentifier: string;
  type: RecordType;
  source: RecordSource;
  /** Device clock at the tap, epoch ms. */
  deviceTapMs: number;
  /** Most recent clock offset at the tap; 0 when none was measured (Req 18.5, 18.14). */
  appliedOffsetMs: number;
  /** Absent when no offset was measured. */
  offsetUncertaintyMs?: number;
  /** True when no offset measurement had succeeded at the tap (Req 18.14). */
  uncorrected: boolean;
  startNumber?: number;
  transponderCode?: string;
}

/** A record in the queue. Ascending `sequence` is the order of recording. */
export interface QueuedRecord extends NewQueuedRecord {
  /** Monotonic number given by the storage when the record was appended. Not a timestamp. */
  sequence: number;
}

/** The queue of one event and station. */
export interface QueueScope {
  eventId: string;
  stationId: string;
}

/** Why uploads are failing or stopped. */
export type QueueErrorKind =
  /** No answer: offline, timeout, or a page that is not the API (captive portal). Retried. */
  | 'network'
  /** 5xx, 408 or 429. Retried. */
  | 'server'
  /** The device storage failed to remove acknowledged records. Retried. */
  | 'storage'
  /** 401: the session ended. Uploads stop until `resume()`. */
  | 'unauthorized'
  /** 403: no right to record in this event. Uploads stop until `resume()`. */
  | 'forbidden'
  /** Another 4xx for one single record. Uploads stop until `resume()`; the data stays queued. */
  | 'rejected';

export interface QueueError {
  kind: QueueErrorKind;
  /** HTTP status, 0 when no answer arrived. */
  status: number;
  /** Server error code (`unauthorized`, `validation_failed`, …) or `network_error`. */
  code: string;
  message: string;
  /** For `rejected`: the record the server refused. */
  recordIdentifier?: string;
}

/** The kinds that stop the uploads until `resume()`. */
export const BLOCKING_ERROR_KINDS: readonly QueueErrorKind[] = [
  'unauthorized',
  'forbidden',
  'rejected',
];

/** Immutable snapshot of the queue; a new object whenever something changed. */
export interface QueueState {
  /** Records on the device that the server has not acknowledged yet. */
  pending: number;
  /** False while the browser reports no network or the last request got no answer (Req 6.4). */
  online: boolean;
  /** An upload request is in flight. */
  uploading: boolean;
  /** Uploads are stopped (401, 403, rejected record) until `resume()`. */
  blocked: boolean;
  error: QueueError | null;
  /** Device time of the next automatic retry; null when none is scheduled. */
  nextRetryAtMs: number | null;
  /** Device time of the last acknowledgement from the server. */
  lastUploadAtMs: number | null;
}
