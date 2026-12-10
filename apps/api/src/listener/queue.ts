/**
 * Upload queue of the timer-box listener (roadmap 5.1).
 *
 * Parsed lines become upload items with a record identifier of their own; the API is
 * idempotent by that identifier, so a retried batch never stores a record twice.
 *
 * The queue batches for `batchMs`, uploads one batch at a time and keeps a failed batch for a
 * later attempt with exponential backoff. It lives in memory: records that were not uploaded
 * when the process stops are logged and lost (see the documentation).
 */
import type { RecordSource, RecordType } from '@open-timing/shared';
import type { ListenerLogger } from './log.js';

/** Largest batch the API accepts in one upload. */
export const MAX_UPLOAD_BATCH = 1000;
/** Longest wait between two attempts after failures. */
const MAX_BACKOFF_MS = 30_000;

/** One line as it is sent to `POST /api/events/:eventId/time-records`. */
export interface UploadRecord {
  readonly recordIdentifier: string;
  readonly type: RecordType;
  readonly source: RecordSource;
  readonly deviceTapMs: number;
  readonly appliedOffsetMs: number;
  /** The hardware clock was not measured against the server clock. */
  readonly uncorrected: boolean;
  readonly stationId: string;
  readonly stationName: string;
  readonly startNumber?: number;
  readonly transponderCode?: string;
}

/** A parsed line, before the queue adds the identifier and station. */
export interface QueuedLine {
  readonly type: RecordType;
  readonly deviceTapMs?: number;
  readonly startNumber?: number;
  readonly transponderCode?: string;
}

export type Upload = (records: readonly UploadRecord[]) => Promise<void>;

export interface RecordQueueOptions {
  readonly upload: Upload;
  readonly now: () => number;
  readonly newIdentifier: () => string;
  readonly stationId: string;
  readonly stationName: string;
  readonly batchMs: number;
  readonly log: ListenerLogger;
}

export class RecordQueue {
  private pending: UploadRecord[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> | undefined;
  private failures = 0;
  private stopped = false;
  /** Set by a failed flush; the retry is scheduled once the flush has finished. */
  private retryDelay: number | undefined;

  constructor(private readonly options: RecordQueueOptions) {}

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Adds a parsed line. The returned record is what the next upload sends. */
  add(line: QueuedLine): UploadRecord {
    const record: UploadRecord = {
      recordIdentifier: this.options.newIdentifier(),
      type: line.type,
      source: line.transponderCode === undefined ? 'online' : 'transponder',
      deviceTapMs: line.deviceTapMs ?? this.options.now(),
      appliedOffsetMs: 0,
      uncorrected: true,
      stationId: this.options.stationId,
      stationName: this.options.stationName,
      ...(line.startNumber !== undefined ? { startNumber: line.startNumber } : {}),
      ...(line.transponderCode !== undefined ? { transponderCode: line.transponderCode } : {}),
    };
    this.pending.push(record);
    this.schedule(this.options.batchMs);
    return record;
  }

  private schedule(delayMs: number): void {
    if (this.stopped || this.timer !== undefined || this.flushing !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delayMs);
  }

  /** Uploads everything pending now. Concurrent calls share the running upload. */
  async flush(): Promise<void> {
    if (this.flushing !== undefined) return this.flushing;
    const run = this.runFlush().finally(() => {
      this.flushing = undefined;
      const retry = this.retryDelay;
      this.retryDelay = undefined;
      if (retry !== undefined) this.schedule(retry);
    });
    this.flushing = run;
    return run;
  }

  private async runFlush(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    while (this.pending.length > 0) {
      const batch = this.pending.splice(0, MAX_UPLOAD_BATCH);
      try {
        await this.options.upload(batch);
        this.failures = 0;
        this.options.log.info('Uploaded records.', { count: batch.length });
      } catch (error) {
        this.pending.unshift(...batch);
        this.failures++;
        const delay = Math.min(this.options.batchMs * 2 ** this.failures, MAX_BACKOFF_MS);
        this.options.log.warn('Upload failed; keeping the records for a retry.', {
          pending: this.pending.length,
          attempt: this.failures,
          retryInMs: delay,
          error: error instanceof Error ? error.message : String(error),
        });
        this.retryDelay = delay;
        return;
      }
    }
  }

  /** Stops the timer and uploads what is left once. Returns what could not be uploaded. */
  async stop(): Promise<number> {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    await this.flush();
    if (this.pending.length > 0) {
      this.options.log.error('Stopping with unsent records.', { pending: this.pending.length });
    }
    return this.pending.length;
  }
}
