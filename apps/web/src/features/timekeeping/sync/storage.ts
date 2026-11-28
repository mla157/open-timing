import type { NewQueuedRecord, QueuedRecord, QueueScope, StationInfo } from './types';

/**
 * Device storage of the timekeeping view: the queue of records the server has not acknowledged
 * and the station of this device per event. `IndexedDbSyncStorage` is the real one,
 * `MemorySyncStorage` serves tests and browsers without IndexedDB.
 *
 * Contract:
 * - `append` gives the record the next sequence number of the storage, strictly higher than
 *   every sequence given before, even after removals. Calls made one after the other (each
 *   started after the previous was called) get ascending numbers in call order.
 * - `append` resolves only when the record is stored durably.
 * - `peek` returns the records of one scope in ascending sequence order.
 */
export interface SyncStorage {
  append(record: NewQueuedRecord): Promise<QueuedRecord>;
  /** The oldest `limit` records of the scope, oldest first. */
  peek(scope: QueueScope, limit: number): Promise<QueuedRecord[]>;
  /** Deletes the records with these sequence numbers (unique in the storage). Unknown ones are ignored. */
  remove(sequences: readonly number[]): Promise<void>;
  count(scope: QueueScope): Promise<number>;
  getStation(eventId: string): Promise<StationInfo | undefined>;
  putStation(eventId: string, station: StationInfo): Promise<void>;
  /** Releases the connection. The storage must not be used afterwards. */
  close(): void;
}

/** A storage that keeps everything in memory. Two instances share nothing. */
export class MemorySyncStorage implements SyncStorage {
  private nextSequence = 1;
  private readonly records: QueuedRecord[] = [];
  private readonly stations = new Map<string, StationInfo>();

  append(record: NewQueuedRecord): Promise<QueuedRecord> {
    const stored: QueuedRecord = { ...record, sequence: this.nextSequence };
    this.nextSequence += 1;
    this.records.push(stored);
    return Promise.resolve({ ...stored });
  }

  peek(scope: QueueScope, limit: number): Promise<QueuedRecord[]> {
    return Promise.resolve(
      this.records
        .filter((r) => r.eventId === scope.eventId && r.stationId === scope.stationId)
        .slice(0, limit)
        .map((r) => ({ ...r })),
    );
  }

  remove(sequences: readonly number[]): Promise<void> {
    const doomed = new Set(sequences);
    for (let i = this.records.length - 1; i >= 0; i -= 1) {
      const r = this.records[i];
      if (r !== undefined && doomed.has(r.sequence)) this.records.splice(i, 1);
    }
    return Promise.resolve();
  }

  count(scope: QueueScope): Promise<number> {
    return Promise.resolve(
      this.records.filter((r) => r.eventId === scope.eventId && r.stationId === scope.stationId)
        .length,
    );
  }

  getStation(eventId: string): Promise<StationInfo | undefined> {
    const station = this.stations.get(eventId);
    return Promise.resolve(station === undefined ? undefined : { ...station });
  }

  putStation(eventId: string, station: StationInfo): Promise<void> {
    this.stations.set(eventId, { ...station });
    return Promise.resolve();
  }

  close(): void {
    // Nothing to release.
  }
}
