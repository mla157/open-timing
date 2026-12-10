/**
 * Time record ingestion, correction, assignment and participation status
 * (Req 5.1-5.5, 5.8, 5.10, 16.6, 17.12-17.14, 18.1, 18.2, 18.6, 18.12).
 *
 * Every write runs in a transaction holding the event lock, recalculates the results of the
 * event (Req 7.1) and, after the commit, notifies the SSE streams (Req 5.9).
 */
import { randomUUID } from 'node:crypto';
import {
  computeEffectiveTimeMs,
  DEFAULT_MAX_RECORDS_PER_NUMBER,
  ingestTimeRecords,
  resolveClockCorrection,
  type IncomingTimeRecord,
} from '@open-timing/domain';
import {
  PARTICIPATION_STATUSES,
  RECORD_SOURCES,
  RECORD_TYPES,
  type Event,
  type ParticipationStatus,
  type RecordSource,
  type RecordType,
} from '@open-timing/shared';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadViewableEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import type { Repositories, TimeRecordRow } from '../db/repositories.js';
import type { StreamMessage } from '../events/event-bus.js';
import { eventTransaction, recalculateResults } from '../events/results-service.js';
import { badRequest, conflict, errorResponseSchema, notFound } from '../http/errors.js';
import { eventParams } from './schemas.js';

/** Largest batch accepted in one upload. */
export const MAX_BATCH_SIZE = 1000;
const MAX_MS = Number.MAX_SAFE_INTEGER;

interface UploadItem {
  recordIdentifier: string;
  type: RecordType;
  source: RecordSource;
  /** Device timestamp at the moment of the tap (epoch ms, device clock). */
  deviceTapMs: number;
  /** Clock offset applied on the device. Omitted when no measurement succeeded (Req 18.14). */
  appliedOffsetMs?: number;
  offsetUncertaintyMs?: number;
  uncorrected?: boolean;
  stationId?: string;
  /** Used when the station is not yet known to the event (Req 18.3). */
  stationName?: string;
  startNumber?: number;
  transponderCode?: string;
}

type ItemStatus = 'stored' | 'duplicate' | 'discarded';

const recordSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    eventId: { type: 'string' },
    registrationId: { type: 'string' },
    startNumber: { type: 'integer' },
    recordIdentifier: { type: 'string' },
    type: { type: 'string', enum: [...RECORD_TYPES] },
    stationId: { type: 'string' },
    serverReceivedAt: { type: 'integer' },
    effectiveTimeMs: { type: 'integer' },
    source: { type: 'string', enum: [...RECORD_SOURCES] },
    deviceTapMs: { type: 'integer' },
    appliedOffsetMs: { type: 'integer' },
    offsetUncertaintyMs: { type: 'integer' },
    uncorrected: { type: 'boolean' },
    transponderCode: { type: 'string' },
    flaggedForReview: { type: 'boolean' },
    deleted: { type: 'boolean' },
  },
} as const;

const recordParams = {
  type: 'object',
  properties: { eventId: { type: 'string' }, recordId: { type: 'string' } },
} as const;

/** API representation of a record: stored fields plus the start number of the linked registration. */
export type TimeRecordView = TimeRecordRow & { startNumber?: number };

export function toRecordView(
  row: TimeRecordRow,
  startNumbers: ReadonlyMap<string, number | undefined>,
): TimeRecordView {
  const startNumber =
    row.registrationId === undefined ? undefined : startNumbers.get(row.registrationId);
  return startNumber === undefined ? row : { ...row, startNumber };
}

async function startNumberMap(repos: Repositories, eventId: string) {
  return new Map(
    (await repos.registrations.listByEvent(eventId)).map((r) => [r.id, r.startNumber] as const),
  );
}

/** Whether a record of `type` for the registration exceeds the maximum (Req 16.6). */
async function exceedsMaximum(
  repos: Repositories,
  event: Event,
  registrationId: string,
  type: RecordType,
  excludeRecordId: string,
): Promise<boolean> {
  const max = event.maxRecordsPerNumber ?? DEFAULT_MAX_RECORDS_PER_NUMBER;
  const others = (await repos.timeRecords.listByEvent(event.id)).filter(
    (r) => r.registrationId === registrationId && r.type === type && r.id !== excludeRecordId,
  );
  return others.length + 1 > max;
}

export function registerTimeRecordRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const record = requireAction('timeRecord.record', 'eventId');
  const view = requireAction('timeRecord.view', 'eventId');

  const publish = (eventId: string, ...messages: StreamMessage[]): void => {
    for (const message of messages) ctx.bus.publish(eventId, message);
  };

  app.post<{ Params: { eventId: string }; Body: { records: UploadItem[] } }>(
    '/api/events/:eventId/time-records',
    {
      preHandler: record,
      schema: {
        tags: ['timekeeping'],
        summary:
          'Upload a batch of time records (timekeepers with a grant, organizers, administrators). Idempotent by recordIdentifier: a known identifier keeps the stored record and still succeeds. The effective time is deviceTapMs + appliedOffsetMs. Records above the maximum per start number are stored and flagged for review; unknown start numbers and transponder codes are stored unassigned.',
        params: eventParams,
        body: {
          type: 'object',
          required: ['records'],
          additionalProperties: false,
          properties: {
            records: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_BATCH_SIZE,
              items: {
                type: 'object',
                required: ['recordIdentifier', 'type', 'source', 'deviceTapMs'],
                additionalProperties: false,
                properties: {
                  recordIdentifier: { type: 'string', minLength: 1, maxLength: 200 },
                  type: { type: 'string', enum: [...RECORD_TYPES] },
                  source: { type: 'string', enum: [...RECORD_SOURCES] },
                  deviceTapMs: { type: 'integer', minimum: -MAX_MS, maximum: MAX_MS },
                  appliedOffsetMs: { type: 'integer', minimum: -MAX_MS / 2, maximum: MAX_MS / 2 },
                  offsetUncertaintyMs: { type: 'integer', minimum: 0, maximum: MAX_MS },
                  uncorrected: { type: 'boolean' },
                  stationId: { type: 'string', minLength: 1, maxLength: 100 },
                  stationName: { type: 'string', minLength: 1, maxLength: 100 },
                  startNumber: { type: 'integer', minimum: 1 },
                  transponderCode: { type: 'string', minLength: 1, maxLength: 100 },
                },
              },
            },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              stored: { type: 'integer' },
              duplicates: { type: 'integer' },
              discarded: { type: 'integer' },
              results: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    recordIdentifier: { type: 'string' },
                    status: { type: 'string', enum: ['stored', 'duplicate', 'discarded'] },
                    record: recordSchema,
                  },
                },
              },
            },
          },
          400: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const receivedAt = request.receivedAt;
      const items = request.body.records;

      const incoming: IncomingTimeRecord[] = items.map((item) => {
        const correction =
          item.appliedOffsetMs === undefined
            ? resolveClockCorrection(undefined)
            : {
                appliedOffsetMs: item.appliedOffsetMs,
                offsetUncertaintyMs: item.offsetUncertaintyMs,
                uncorrected: item.uncorrected ?? false,
              };
        const offsetUncertaintyMs = item.offsetUncertaintyMs ?? correction.offsetUncertaintyMs;
        return {
          recordIdentifier: item.recordIdentifier,
          type: item.type,
          source: item.source,
          effectiveTimeMs: computeEffectiveTimeMs(item.deviceTapMs, correction.appliedOffsetMs),
          deviceTapMs: item.deviceTapMs,
          appliedOffsetMs: correction.appliedOffsetMs,
          uncorrected: item.appliedOffsetMs === undefined ? true : correction.uncorrected,
          ...(offsetUncertaintyMs !== undefined ? { offsetUncertaintyMs } : {}),
          ...(item.stationId !== undefined ? { stationId: item.stationId } : {}),
          ...(item.startNumber !== undefined ? { startNumber: item.startNumber } : {}),
          ...(item.transponderCode !== undefined ? { transponderCode: item.transponderCode } : {}),
        };
      });

      const outcome = await eventTransaction(ctx.store, event.id, async (r) => {
        const fresh = await r.events.findById(event.id);
        if (fresh === undefined) throw notFound('Event not found.');

        // Stations are created on first use (Req 18.2, 18.3).
        const seenStations = new Set<string>();
        for (const item of items) {
          if (item.stationId === undefined || seenStations.has(item.stationId)) continue;
          seenStations.add(item.stationId);
          const known = await r.stations.findById(item.stationId);
          if (known === undefined) {
            await r.stations.insert({
              id: item.stationId,
              eventId: event.id,
              name: item.stationName ?? item.stationId,
            });
          } else if (known.eventId !== event.id) {
            throw conflict('station_conflict', 'The station identifier belongs to another event.');
          }
        }

        const existing = (await r.timeRecords.listByEvent(event.id, { includeDeleted: true })).map(
          (row) => ({ ...row, auditTrail: [] }),
        );
        const registrations = await r.registrations.listByEvent(event.id);
        const ingested = ingestTimeRecords(incoming, {
          eventId: event.id,
          existing,
          registrations,
          maxRecordsPerNumber: fresh.maxRecordsPerNumber,
          transponderIntervalMs: fresh.transponderIntervalMs,
          serverReceivedAt: receivedAt,
          newId: randomUUID,
        });

        const stored = new Map<string, TimeRecordRow>();
        const expectedCodeLength = fresh.transponderCodeLength;
        for (const added of ingested.added) {
          const { auditTrail: _trail, ...fields } = added;
          void _trail;
          // A read whose code length differs from the configured reader is kept but reviewed
          // (roadmap 5.3): it may carry a prefix or a truncated code.
          const row: TimeRecordRow = {
            ...fields,
            flaggedForReview:
              fields.flaggedForReview ||
              (expectedCodeLength !== undefined &&
                fields.transponderCode !== undefined &&
                fields.transponderCode.length !== expectedCodeLength),
          };
          if (await r.timeRecords.insertIfAbsent(row)) stored.set(row.recordIdentifier, row);
        }
        if (stored.size > 0) await recalculateResults(r, fresh);
        const numbers = await startNumberMap(r, event.id);
        const discarded = new Set(ingested.discarded.map((d) => d.recordIdentifier));
        return { stored, discarded, numbers };
      });

      const seen = new Set<string>();
      const results = items.map((item) => {
        const first = !seen.has(item.recordIdentifier);
        seen.add(item.recordIdentifier);
        const row = first ? outcome.stored.get(item.recordIdentifier) : undefined;
        const status: ItemStatus =
          row !== undefined
            ? 'stored'
            : first && outcome.discarded.has(item.recordIdentifier)
              ? 'discarded'
              : 'duplicate';
        return {
          recordIdentifier: item.recordIdentifier,
          status,
          ...(row !== undefined ? { record: toRecordView(row, outcome.numbers) } : {}),
        };
      });

      if (outcome.stored.size > 0) {
        publish(
          event.id,
          ...[...outcome.stored.values()].map((row) => ({
            event: 'record.created',
            data: toRecordView(row, outcome.numbers),
          })),
          { event: 'results.updated', data: { eventId: event.id } },
        );
      }
      return {
        stored: outcome.stored.size,
        duplicates: results.filter((x) => x.status === 'duplicate').length,
        discarded: results.filter((x) => x.status === 'discarded').length,
        results,
      };
    },
  );

  app.get<{
    Params: { eventId: string };
    Querystring: { includeDeleted?: boolean; flagged?: boolean; unassigned?: boolean };
  }>(
    '/api/events/:eventId/time-records',
    {
      preHandler: view,
      schema: {
        tags: ['timekeeping'],
        summary:
          'List time records ordered by effective time, with review flags (flaggedForReview) and the start number of the linked registration',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            includeDeleted: { type: 'boolean' },
            flagged: { type: 'boolean' },
            unassigned: { type: 'boolean' },
          },
        },
        response: {
          200: { type: 'object', properties: { records: { type: 'array', items: recordSchema } } },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const { includeDeleted, flagged, unassigned } = request.query;
      const numbers = await startNumberMap(repos, event.id);
      const rows = (
        await repos.timeRecords.listByEvent(event.id, { includeDeleted: includeDeleted === true })
      )
        .filter((r) => flagged !== true || r.flaggedForReview)
        .filter((r) => unassigned !== true || r.registrationId === undefined);
      return { records: rows.map((r) => toRecordView(r, numbers)) };
    },
  );

  async function loadRecord(r: Repositories, eventId: string, recordId: string) {
    const row = await r.timeRecords.findById(recordId);
    if (row === undefined || row.eventId !== eventId) throw notFound('Time record not found.');
    return row;
  }

  /** Snapshot stored as `previousValue` of a correction (Req 5.5). */
  const snapshot = (row: TimeRecordRow) => ({
    effectiveTimeMs: row.effectiveTimeMs,
    type: row.type,
    registrationId: row.registrationId ?? null,
    flaggedForReview: row.flaggedForReview,
    deleted: row.deleted,
  });

  app.patch<{
    Params: { eventId: string; recordId: string };
    Body: { effectiveTimeMs?: number; type?: RecordType; flaggedForReview?: boolean };
  }>(
    '/api/events/:eventId/time-records/:recordId',
    {
      preHandler: record,
      schema: {
        tags: ['timekeeping'],
        summary:
          'Correct a time record (effective time, record type) or set/clear its review flag. Keeps an audit entry with the previous value, the user and the change time. The raw device values stay unchanged.',
        params: recordParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            effectiveTimeMs: { type: 'integer', minimum: -MAX_MS, maximum: MAX_MS },
            type: { type: 'string', enum: [...RECORD_TYPES] },
            flaggedForReview: { type: 'boolean' },
          },
        },
        response: {
          200: { type: 'object', properties: { record: recordSchema } },
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const body = request.body;
      const { updated, numbers } = await eventTransaction(ctx.store, event.id, async (r) => {
        const fresh = await r.events.findById(event.id);
        if (fresh === undefined) throw notFound('Event not found.');
        const current = await loadRecord(r, event.id, request.params.recordId);
        if (current.deleted) throw conflict('record_deleted', 'The time record was deleted.');
        const patch: Partial<TimeRecordRow> = {};
        if (body.effectiveTimeMs !== undefined) patch.effectiveTimeMs = body.effectiveTimeMs;
        if (body.type !== undefined) patch.type = body.type;
        if (body.flaggedForReview !== undefined) patch.flaggedForReview = body.flaggedForReview;
        if (
          body.flaggedForReview === undefined &&
          body.type !== undefined &&
          body.type !== current.type &&
          current.registrationId !== undefined &&
          (await exceedsMaximum(r, fresh, current.registrationId, body.type, current.id))
        ) {
          patch.flaggedForReview = true;
        }
        await r.timeRecords.update(current.id, patch);
        await audit(
          ctx,
          {
            entity: 'time_record',
            entityId: current.id,
            action: 'time_record.correct',
            userId: request.auth?.user.id,
            previousValue: snapshot(current),
            details: { eventId: event.id, fields: Object.keys(body) },
          },
          r,
        );
        await recalculateResults(r, fresh);
        return {
          updated: await loadRecord(r, event.id, current.id),
          numbers: await startNumberMap(r, event.id),
        };
      });
      const recordView = toRecordView(updated, numbers);
      publish(
        event.id,
        { event: 'record.updated', data: recordView },
        { event: 'results.updated', data: { eventId: event.id } },
      );
      return { record: recordView };
    },
  );

  app.post<{
    Params: { eventId: string; recordId: string };
    Body: { startNumber?: number; registrationId?: string };
  }>(
    '/api/events/:eventId/time-records/:recordId/assign',
    {
      preHandler: record,
      schema: {
        tags: ['timekeeping'],
        summary:
          'Assign a time record (typically an unassigned one) to a registration by start number or registration id. Flags the record when it exceeds the maximum for the registration. Audited.',
        params: recordParams,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            startNumber: { type: 'integer', minimum: 1 },
            registrationId: { type: 'string', minLength: 1 },
          },
        },
        response: {
          200: { type: 'object', properties: { record: recordSchema } },
          400: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const { startNumber, registrationId } = request.body;
      if ((startNumber === undefined) === (registrationId === undefined)) {
        throw badRequest(
          'assignment_target_required',
          'Pass exactly one of startNumber and registrationId.',
        );
      }
      const { updated, numbers } = await eventTransaction(ctx.store, event.id, async (r) => {
        const fresh = await r.events.findById(event.id);
        if (fresh === undefined) throw notFound('Event not found.');
        const current = await loadRecord(r, event.id, request.params.recordId);
        if (current.deleted) throw conflict('record_deleted', 'The time record was deleted.');
        const registrations = await r.registrations.listByEvent(event.id);
        const target =
          startNumber !== undefined
            ? registrations.find((x) => x.startNumber === startNumber)
            : registrations.find((x) => x.id === registrationId);
        if (target === undefined) throw notFound('Registration not found.');
        const flagged =
          current.flaggedForReview ||
          (await exceedsMaximum(r, fresh, target.id, current.type, current.id));
        await r.timeRecords.update(current.id, {
          registrationId: target.id,
          flaggedForReview: flagged,
        });
        await audit(
          ctx,
          {
            entity: 'time_record',
            entityId: current.id,
            action: 'time_record.assign',
            userId: request.auth?.user.id,
            previousValue: snapshot(current),
            details: { eventId: event.id, registrationId: target.id },
          },
          r,
        );
        await recalculateResults(r, fresh);
        return {
          updated: await loadRecord(r, event.id, current.id),
          numbers: await startNumberMap(r, event.id),
        };
      });
      const recordView = toRecordView(updated, numbers);
      publish(
        event.id,
        { event: 'record.updated', data: recordView },
        { event: 'results.updated', data: { eventId: event.id } },
      );
      return { record: recordView };
    },
  );

  app.delete<{ Params: { eventId: string; recordId: string } }>(
    '/api/events/:eventId/time-records/:recordId',
    {
      preHandler: record,
      schema: {
        tags: ['timekeeping'],
        summary:
          'Delete a time record. The record is kept and marked deleted; an audit entry keeps the previous value, the user and the change time. Deleting a deleted record changes nothing.',
        params: recordParams,
        response: {
          200: { type: 'object', properties: { record: recordSchema } },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const { updated, numbers, changed } = await eventTransaction(
        ctx.store,
        event.id,
        async (r) => {
          const fresh = await r.events.findById(event.id);
          if (fresh === undefined) throw notFound('Event not found.');
          const current = await loadRecord(r, event.id, request.params.recordId);
          const numbers = await startNumberMap(r, event.id);
          if (current.deleted) return { updated: current, numbers, changed: false };
          await r.timeRecords.update(current.id, { deleted: true });
          await audit(
            ctx,
            {
              entity: 'time_record',
              entityId: current.id,
              action: 'time_record.delete',
              userId: request.auth?.user.id,
              previousValue: snapshot(current),
              details: { eventId: event.id },
            },
            r,
          );
          await recalculateResults(r, fresh);
          return { updated: { ...current, deleted: true }, numbers, changed: true };
        },
      );
      const recordView = toRecordView(updated, numbers);
      if (changed) {
        publish(
          event.id,
          { event: 'record.deleted', data: recordView },
          { event: 'results.updated', data: { eventId: event.id } },
        );
      }
      return { record: recordView };
    },
  );

  app.put<{
    Params: { eventId: string; registrationId: string };
    Body: { participationStatus: ParticipationStatus };
  }>(
    '/api/events/:eventId/registrations/:registrationId/participation-status',
    {
      preHandler: record,
      schema: {
        tags: ['timekeeping'],
        summary:
          'Mark a registration as DNS, DNF or DSQ, or back to ok (timekeepers with a grant, organizers). Marked registrations are excluded from the ranking and keep their status in the results.',
        params: {
          type: 'object',
          properties: { eventId: { type: 'string' }, registrationId: { type: 'string' } },
        },
        body: {
          type: 'object',
          required: ['participationStatus'],
          additionalProperties: false,
          properties: {
            participationStatus: { type: 'string', enum: [...PARTICIPATION_STATUSES] },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              registrationId: { type: 'string' },
              participationStatus: { type: 'string', enum: [...PARTICIPATION_STATUSES] },
            },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      const { participationStatus } = request.body;
      await eventTransaction(ctx.store, event.id, async (r) => {
        const fresh = await r.events.findById(event.id);
        if (fresh === undefined) throw notFound('Event not found.');
        const reg = await r.registrations.findById(request.params.registrationId);
        if (reg === undefined || reg.eventId !== event.id) {
          throw notFound('Registration not found.');
        }
        if (reg.participationStatus === participationStatus) return;
        await r.registrations.update(reg.id, { participationStatus });
        await audit(
          ctx,
          {
            entity: 'registration',
            entityId: reg.id,
            action: 'registration.participation_status',
            userId: request.auth?.user.id,
            previousValue: { participationStatus: reg.participationStatus },
            details: { eventId: event.id, participationStatus },
          },
          r,
        );
        await recalculateResults(r, fresh);
      });
      publish(event.id, { event: 'results.updated', data: { eventId: event.id } });
      return { registrationId: request.params.registrationId, participationStatus };
    },
  );
}
