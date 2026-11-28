import type { Ms, RecordSource, RecordType, Registration, TimeRecord } from '@open-timing/shared';

/** Default maximum records per start number and record type (time trial: one start, one finish). */
export const DEFAULT_MAX_RECORDS_PER_NUMBER = 1;

/** A time record as uploaded by a station, before server-side linking and flagging. */
export interface IncomingTimeRecord {
  /** Client-generated, unique per event (Req 18.11). */
  recordIdentifier: string;
  type: RecordType;
  stationId?: string;
  /** `deviceTapMs + appliedOffsetMs`, computed on the device. */
  effectiveTimeMs: Ms;
  source: RecordSource;
  deviceTapMs?: Ms;
  appliedOffsetMs?: Ms;
  offsetUncertaintyMs?: Ms;
  uncorrected: boolean;
  /** Start number entered by the timekeeper (Req 17.2). */
  startNumber?: number;
  /** Code read from a transponder (Req 17.12). */
  transponderCode?: string;
}

export interface IngestionContext {
  eventId: string;
  /** Records already stored for the event (including deleted ones, which still occupy their identifier). */
  existing: readonly TimeRecord[];
  registrations: readonly Registration[];
  /** Defaults to {@link DEFAULT_MAX_RECORDS_PER_NUMBER}. */
  maxRecordsPerNumber?: number | undefined;
  /** Transponder read interval; no de-duplication when undefined or not positive (Req 17.14). */
  transponderIntervalMs?: Ms | undefined;
  /** Server receive time of the batch (audit only). */
  serverReceivedAt: Ms;
  /** Generates ids for new records. */
  newId: () => string;
}

export interface IngestionResult {
  /** All stored records after ingestion: existing records first, then new ones in arrival order. */
  records: TimeRecord[];
  /** Newly stored records. */
  added: TimeRecord[];
  /** Incoming records whose identifier was already stored or repeated earlier in the batch. */
  duplicates: IncomingTimeRecord[];
  /** Transponder reads discarded by the read-interval rule. */
  discarded: IncomingTimeRecord[];
}

/**
 * Finds the registration for an incoming record (Req 17.12, 17.13).
 * A start number takes precedence; otherwise the transponder code is used.
 * Returns undefined when nothing matches, so the record is stored unassigned.
 */
export function linkRegistration(
  incoming: Pick<IncomingTimeRecord, 'startNumber' | 'transponderCode'>,
  eventId: string,
  registrations: readonly Registration[],
): Registration | undefined {
  const inEvent = registrations.filter((r) => r.eventId === eventId);
  if (incoming.startNumber !== undefined) {
    const byNumber = inEvent.find((r) => r.startNumber === incoming.startNumber);
    if (byNumber) return byNumber;
  }
  if (incoming.transponderCode !== undefined) {
    return inEvent.find((r) => r.transponderCode === incoming.transponderCode);
  }
  return undefined;
}

/**
 * True when a transponder read repeats a kept read of the same code and record type
 * less than `intervalMs` apart (Req 17.14).
 */
export function isTransponderDuplicate(
  candidate: { transponderCode?: string | undefined; type: RecordType; effectiveTimeMs: Ms },
  kept: readonly Pick<TimeRecord, 'transponderCode' | 'type' | 'effectiveTimeMs' | 'deleted'>[],
  intervalMs: Ms | undefined,
): boolean {
  if (candidate.transponderCode === undefined || intervalMs === undefined || intervalMs <= 0)
    return false;
  return kept.some(
    (k) =>
      !k.deleted &&
      k.transponderCode === candidate.transponderCode &&
      k.type === candidate.type &&
      Math.abs(k.effectiveTimeMs - candidate.effectiveTimeMs) < intervalMs,
  );
}

/**
 * Ingests a batch of uploaded records (Req 18.11, 18.12, 18.13, 16.5, 16.6, 17.12-17.14).
 *
 * - Idempotent: a record whose identifier is already stored (or earlier in the batch) is skipped.
 * - Records are linked by start number or transponder code; otherwise stored unassigned.
 * - Transponder reads repeating a kept read within the interval are discarded.
 * - A record that exceeds the maximum records for its registration and type is stored and flagged.
 *
 * Pure: inputs are not mutated.
 */
export function ingestTimeRecords(
  incoming: readonly IncomingTimeRecord[],
  ctx: IngestionContext,
): IngestionResult {
  const max = ctx.maxRecordsPerNumber ?? DEFAULT_MAX_RECORDS_PER_NUMBER;
  const records: TimeRecord[] = [...ctx.existing];
  const seen = new Set(ctx.existing.map((r) => r.recordIdentifier));
  const added: TimeRecord[] = [];
  const duplicates: IncomingTimeRecord[] = [];
  const discarded: IncomingTimeRecord[] = [];

  for (const inc of incoming) {
    if (seen.has(inc.recordIdentifier)) {
      duplicates.push(inc);
      continue;
    }

    if (
      isTransponderDuplicate(
        {
          transponderCode: inc.transponderCode,
          type: inc.type,
          effectiveTimeMs: inc.effectiveTimeMs,
        },
        records,
        ctx.transponderIntervalMs,
      )
    ) {
      discarded.push(inc);
      continue;
    }

    const registration = linkRegistration(inc, ctx.eventId, ctx.registrations);
    const registrationId = registration?.id;
    const sameCount =
      registrationId === undefined
        ? 0
        : records.filter(
            (r) => !r.deleted && r.registrationId === registrationId && r.type === inc.type,
          ).length;

    const record: TimeRecord = {
      id: ctx.newId(),
      eventId: ctx.eventId,
      recordIdentifier: inc.recordIdentifier,
      type: inc.type,
      serverReceivedAt: ctx.serverReceivedAt,
      effectiveTimeMs: inc.effectiveTimeMs,
      source: inc.source,
      uncorrected: inc.uncorrected,
      flaggedForReview: registrationId !== undefined && sameCount + 1 > max,
      deleted: false,
      auditTrail: [],
    };
    if (registrationId !== undefined) record.registrationId = registrationId;
    if (inc.stationId !== undefined) record.stationId = inc.stationId;
    if (inc.deviceTapMs !== undefined) record.deviceTapMs = inc.deviceTapMs;
    if (inc.appliedOffsetMs !== undefined) record.appliedOffsetMs = inc.appliedOffsetMs;
    if (inc.offsetUncertaintyMs !== undefined) record.offsetUncertaintyMs = inc.offsetUncertaintyMs;
    if (inc.transponderCode !== undefined) record.transponderCode = inc.transponderCode;

    seen.add(inc.recordIdentifier);
    records.push(record);
    added.push(record);
  }

  return { records, added, duplicates, discarded };
}
