/**
 * What the record list of the timekeeping view shows: the records of the server (from the list
 * call and the SSE stream, Req 5.9) merged with the records of this device that the server has
 * not acknowledged yet (Req 6.4). Pure functions, no React.
 */
import { computeEffectiveTimeMs } from '@open-timing/domain';
import type { RecordSource, RecordType, StartListEntry, TimeRecordView } from '../../api';
import {
  buildRegistrationIndex,
  lookupTransponderCode,
  type IndexableRegistration,
  type RegistrationIndex,
} from './input';
import type { QueuedRecord } from './sync';

/** A registration as the view knows it: the start list entry with the fields the index reads. */
export interface Participant extends IndexableRegistration {
  firstName: string;
  lastName: string;
  startTime?: number | undefined;
  participationStatus: StartListEntry['participationStatus'];
}

export function toParticipant(entry: StartListEntry): Participant {
  return {
    id: entry.registrationId,
    startNumber: entry.startNumber,
    transponderCode: entry.transponderCode,
    firstName: entry.firstName,
    lastName: entry.lastName,
    startTime: entry.startTime,
    participationStatus: entry.participationStatus,
  };
}

export function buildParticipantIndex(entries: readonly StartListEntry[]) {
  return buildRegistrationIndex(entries.map(toParticipant));
}

export function participantName(participant: Pick<Participant, 'firstName' | 'lastName'>): string {
  return `${participant.firstName} ${participant.lastName}`.trim();
}

export interface DisplayRecord {
  /** The identifier of the record, the same on the device and on the server. */
  recordIdentifier: string;
  /** Server id; missing while the record only exists on this device. */
  id?: string;
  type: RecordType;
  source: RecordSource;
  /** `deviceTapMs + appliedOffsetMs`; the corrected time as the API stores it. */
  effectiveTimeMs: number;
  startNumber?: number;
  /** The registration the record is linked to; missing for an Unassigned_Time_Record. */
  participant?: Participant;
  transponderCode?: string;
  /** No registration is linked (Req 5.3): the timekeeper can assign the record by start number. */
  unassigned: boolean;
  uncorrected: boolean;
  flaggedForReview: boolean;
  /** Stored on this device, not yet acknowledged by the server. */
  pending: boolean;
}

function fromServer(record: TimeRecordView, index: RegistrationIndex<Participant>): DisplayRecord {
  const participant =
    record.startNumber === undefined ? undefined : index.byStartNumber.get(record.startNumber);
  return {
    recordIdentifier: record.recordIdentifier,
    id: record.id,
    type: record.type,
    source: record.source,
    effectiveTimeMs: record.effectiveTimeMs,
    ...(record.startNumber !== undefined ? { startNumber: record.startNumber } : {}),
    // A linked record keeps its number even when this device's start list is stale.
    ...(participant !== undefined && record.registrationId !== undefined ? { participant } : {}),
    ...(record.transponderCode !== undefined ? { transponderCode: record.transponderCode } : {}),
    unassigned: record.registrationId === undefined,
    uncorrected: record.uncorrected,
    flaggedForReview: record.flaggedForReview,
    pending: false,
  };
}

function fromDevice(record: QueuedRecord, index: RegistrationIndex<Participant>): DisplayRecord {
  // The server links by start number, or by transponder code when there is no number. The
  // device does the same with its copy of the start list.
  const byCode =
    record.transponderCode === undefined
      ? undefined
      : lookupTransponderCode(index, record.transponderCode);
  const participant =
    record.startNumber === undefined ? byCode : index.byStartNumber.get(record.startNumber);
  const startNumber = participant?.startNumber ?? record.startNumber;
  return {
    recordIdentifier: record.recordIdentifier,
    type: record.type,
    source: record.source,
    effectiveTimeMs: computeEffectiveTimeMs(record.deviceTapMs, record.appliedOffsetMs),
    ...(startNumber !== undefined ? { startNumber } : {}),
    ...(participant !== undefined ? { participant } : {}),
    ...(record.transponderCode !== undefined ? { transponderCode: record.transponderCode } : {}),
    unassigned: participant === undefined,
    uncorrected: record.uncorrected,
    flaggedForReview: false,
    pending: true,
  };
}

/**
 * 1-based position of a record among the records of the same start number and type, oldest
 * first. Undefined when the record has no start number. Explains a review flag: the n-th time
 * for a number is the one that exceeded the maximum.
 */
export function recordOrdinal(
  record: DisplayRecord,
  records: readonly DisplayRecord[],
): number | undefined {
  const numberOf = (other: DisplayRecord): number | undefined =>
    other.startNumber ?? other.participant?.startNumber;
  const number = numberOf(record);
  if (number === undefined) return undefined;
  const same = records
    .filter((other) => numberOf(other) === number && other.type === record.type)
    .sort(
      (a, b) =>
        a.effectiveTimeMs - b.effectiveTimeMs ||
        a.recordIdentifier.localeCompare(b.recordIdentifier),
    );
  const index = same.findIndex((other) => other.recordIdentifier === record.recordIdentifier);
  return index < 0 ? undefined : index + 1;
}

/**
 * The records to show, newest effective time first. The server's version of a record wins over
 * the copy on the device (same `recordIdentifier`), so a record that was just uploaded does not
 * show twice, and a correction by an organizer shows its corrected time.
 */
export function mergeRecords(
  server: Iterable<TimeRecordView>,
  pending: readonly QueuedRecord[],
  index: RegistrationIndex<Participant>,
): DisplayRecord[] {
  const known = new Set<string>();
  const records: DisplayRecord[] = [];
  for (const record of server) {
    if (record.deleted) continue;
    known.add(record.recordIdentifier);
    records.push(fromServer(record, index));
  }
  for (const record of pending) {
    if (!known.has(record.recordIdentifier)) records.push(fromDevice(record, index));
  }
  // Array.prototype.sort is stable: records with the same time keep the order they came in.
  return records.sort((a, b) => b.effectiveTimeMs - a.effectiveTimeMs);
}

export type RecordCounts = ReadonlyMap<string, number>;

const countKey = (type: RecordType, startNumber: number): string => `${type}:${startNumber}`;

/** How many records of each type exist per start number (Req 16.4). */
export function countRecordsByNumber(records: readonly DisplayRecord[]): RecordCounts {
  const counts = new Map<string, number>();
  for (const record of records) {
    if (record.unassigned || record.startNumber === undefined) continue;
    const key = countKey(record.type, record.startNumber);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function countFor(counts: RecordCounts, startNumber: number, type: RecordType): number {
  return counts.get(countKey(type, startNumber)) ?? 0;
}
