/** Registration CSV import and export, Event JSON export and import (Req 4.5, 4.6, 15.1, 15.2, 15.5, 15.6). */
import { randomUUID } from 'node:crypto';
import {
  exportEventJson,
  importEventJson,
  parseRegistrationCsv,
  printRegistrationCsv,
  REGISTRATION_CSV_COLUMNS,
  type RegistrationCsvMapping,
  type RegistrationCsvRow,
} from '@open-timing/domain';
import type { AgeGroup, AuditEntry, Event, Station } from '@open-timing/shared';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import {
  createRepositories,
  type RegistrationRow,
  type TimeRecordRow,
} from '../db/repositories.js';
import {
  buildRegistration,
  findRegistrationConflict,
  lockEvent,
} from '../events/registration-service.js';
import { recalculateEventResults, recalculateResults } from '../events/results-service.js';
import { toEventView } from '../events/service.js';
import { HttpError, badRequest, errorResponseSchema } from '../http/errors.js';
import { XLSX_CONTENT_TYPE, readExcelRows, rowsToCsv, writeExcelRows } from '../excel.js';
import { eventParams, eventSchema } from './schemas.js';

const CSV_BODY_LIMIT = 5 * 1024 * 1024;
const JSON_BODY_LIMIT = 100 * 1024 * 1024;

export interface RejectedRow {
  /** 1-based data row (the header is row 0). */
  row: number;
  /** 1-based line in the file; present for format errors. */
  line?: number;
  column?: string;
  message: string;
}

function toCsvRow(r: RegistrationRow): RegistrationCsvRow {
  return {
    firstName: r.firstName,
    lastName: r.lastName,
    birthDate: r.birthDate,
    gender: r.gender,
    contact: r.contact,
    ...(r.startNumber !== undefined ? { startNumber: r.startNumber } : {}),
    ...(r.startTime !== undefined ? { startTime: r.startTime } : {}),
    ...(r.transponderCode !== undefined ? { transponderCode: r.transponderCode } : {}),
    participationStatus: r.participationStatus,
  };
}

/** The registration as the text cells of the CSV columns (Excel export). */
function toExcelRow(r: RegistrationRow): string[] {
  const values: Record<(typeof REGISTRATION_CSV_COLUMNS)[number], string> = {
    first_name: r.firstName,
    last_name: r.lastName,
    birth_date: r.birthDate,
    gender: r.gender,
    contact: r.contact,
    start_number: r.startNumber?.toString() ?? '',
    start_time: r.startTime?.toString() ?? '',
    transponder_code: r.transponderCode ?? '',
    participation_status: r.participationStatus,
  };
  return REGISTRATION_CSV_COLUMNS.map((column) => values[column]);
}

function invalidDocument(errors: readonly string[]): HttpError {
  return new HttpError(
    400,
    'invalid_event_json',
    'The event file is invalid.',
    {},
    errors.slice(0, 100).map((message) => ({ field: '(body)', message })),
  );
}

export function registerImportExportRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('registration.manage');

  for (const type of ['text/csv', 'application/csv']) {
    app.addContentTypeParser(
      type,
      { parseAs: 'buffer', bodyLimit: CSV_BODY_LIMIT },
      (_req, body, done) => {
        done(null, body);
      },
    );
  }
  app.addContentTypeParser(
    XLSX_CONTENT_TYPE,
    { parseAs: 'buffer', bodyLimit: CSV_BODY_LIMIT },
    (_req, body, done) => {
      done(null, body);
    },
  );

  // --- registration CSV ------------------------------------------------------------------

  app.post<{
    Params: { eventId: string };
    Querystring: { mapping?: string; dryRun?: boolean };
    Body: Buffer;
  }>(
    '/api/events/:eventId/registrations/import',
    {
      preHandler: manage,
      bodyLimit: CSV_BODY_LIMIT,
      schema: {
        tags: ['import/export'],
        summary:
          'Import registrations from a CSV or Excel (.xlsx) file (Content-Type: text/csv or the xlsx type). Valid rows are created; the report lists each rejected row with its reason. A malformed file (encoding, headers) is rejected as a whole. `mapping` is a JSON object from registration column to file column (see the import dialog); unmapped file columns are ignored. `dryRun=true` validates and reports without creating anything.',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            mapping: { type: 'string', maxLength: 2000 },
            dryRun: { type: 'boolean' },
          },
        },
        consumes: ['text/csv', XLSX_CONTENT_TYPE],
        response: {
          200: {
            type: 'object',
            properties: {
              total: { type: 'integer' },
              imported: { type: 'integer' },
              rejected: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    row: { type: 'integer' },
                    line: { type: 'integer' },
                    column: { type: 'string' },
                    message: { type: 'string' },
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
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      if (!Buffer.isBuffer(request.body)) {
        throw badRequest(
          'invalid_csv',
          'Send the file with Content-Type: text/csv or the Excel content type.',
        );
      }
      let mapping: RegistrationCsvMapping | undefined;
      if (request.query.mapping !== undefined) {
        let value: unknown;
        try {
          value = JSON.parse(request.query.mapping);
        } catch {
          throw badRequest('invalid_mapping', 'The mapping is not valid JSON.');
        }
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          throw badRequest('invalid_mapping', 'The mapping must be a JSON object.');
        }
        mapping = value as RegistrationCsvMapping;
      }
      // Excel files are read as rows and validated as the CSV text they represent.
      const isExcel = request.headers['content-type']?.split(';')[0]?.trim() === XLSX_CONTENT_TYPE;
      const csvBytes = isExcel
        ? new TextEncoder().encode(rowsToCsv(await readExcelRows(request.body)))
        : new Uint8Array(request.body);
      const parsed = parseRegistrationCsv(csvBytes, { mapping });
      if (!parsed.ok) throw badRequest('invalid_csv', parsed.error);

      const rejected: RejectedRow[] = parsed.errors.map((e) => ({
        row: e.row,
        line: e.line,
        ...(e.column !== undefined ? { column: e.column } : {}),
        message: e.message,
      }));
      // Valid rows keep file order; their row numbers skip the rows that failed parsing.
      const failedRows = new Set(parsed.errors.map((e) => e.row));
      const total = parsed.rows.length + failedRows.size;

      const now = ctx.now();
      // Preview (roadmap 1.7): the same checks run, but nothing is written and nothing is audited.
      const dryRun = request.query.dryRun === true;
      const imported = await ctx.store.db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const r = createRepositories(tx);
        const known = await r.registrations.listByEvent(event.id);
        const groups = await r.ageGroups.listByEvent(event.id);
        let count = 0;
        let rowNumber = 0;
        for (const csvRow of parsed.rows) {
          do rowNumber++;
          while (failedRows.has(rowNumber));
          const conflict = findRegistrationConflict(known, csvRow);
          if (conflict !== undefined) {
            rejected.push({ row: rowNumber, message: conflict.message });
            continue;
          }
          const row = buildRegistration(event, groups, csvRow, now + count);
          // In the preview the row counts as imported for the checks that follow (a duplicate
          // row later in the file is still found) without being stored.
          known.push(row);
          if (dryRun) {
            count++;
            continue;
          }
          await r.registrations.insert(row);
          count++;
        }
        if (!dryRun && count > 0) await recalculateEventResults(r, event.id);
        if (dryRun) return count;
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'registration.import',
            userId: request.auth?.user.id,
            details: { imported: count, rejected: rejected.length },
          },
          r,
        );
        return count;
      });
      rejected.sort((a, b) => a.row - b.row);
      return { total, imported, rejected };
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/registrations/export',
    {
      preHandler: manage,
      schema: {
        tags: ['import/export'],
        summary: 'Export all registrations as CSV (documented column specification)',
        params: eventParams,
        produces: ['text/csv'],
        response: { 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const rows = await repos.registrations.listByEvent(event.id);
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="registrations-${event.id}.csv"`)
        .send(printRegistrationCsv(rows.map(toCsvRow)));
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/registrations/export.xlsx',
    {
      preHandler: manage,
      schema: {
        tags: ['import/export'],
        summary: 'Export all registrations as an Excel file with the columns of the CSV export',
        params: eventParams,
        produces: [XLSX_CONTENT_TYPE],
        response: { 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const rows = await repos.registrations.listByEvent(event.id);
      const sheet = [[...REGISTRATION_CSV_COLUMNS], ...rows.map(toExcelRow)];
      return reply
        .type(XLSX_CONTENT_TYPE)
        .header('Content-Disposition', `attachment; filename="registrations-${event.id}.xlsx"`)
        .send(await writeExcelRows(sheet));
    },
  );

  // --- Event JSON ------------------------------------------------------------------------

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/export',
    {
      preHandler: requireAction('event.manage'),
      schema: {
        tags: ['import/export'],
        summary:
          'Export the event as JSON: settings, age groups, registrations and time records. The results password hash is not exported.',
        params: eventParams,
        produces: ['application/json'],
        response: { 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const timeRecords = await Promise.all(
        (await repos.timeRecords.listByEvent(event.id, { includeDeleted: true })).map(
          async (t) => ({
            ...t,
            auditTrail: (await repos.audit.listFor('time_record', t.id)).map((a): AuditEntry => ({
              entity: a.entity,
              entityId: a.entityId,
              previousValue: a.previousValue ?? null,
              userId: a.userId ?? '',
              changedAt: a.changedAt,
            })),
          }),
        ),
      );
      const json = exportEventJson({
        event,
        ageGroups: await repos.ageGroups.listByEvent(event.id),
        registrations: await repos.registrations.listByEvent(event.id),
        timeRecords,
      });
      return reply
        .type('application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="event-${event.id}.json"`)
        .send(json);
    },
  );

  app.post<{ Body: unknown }>(
    '/api/events/import',
    {
      preHandler: requireAction('event.create'),
      bodyLimit: JSON_BODY_LIMIT,
      schema: {
        tags: ['import/export'],
        summary:
          'Create a new event from an Event JSON export. All identifiers are regenerated and the caller becomes the owner. Results are unpublished because the results password is not part of the export.',
        body: { type: 'object', additionalProperties: true },
        response: {
          201: {
            type: 'object',
            properties: {
              event: eventSchema,
              imported: {
                type: 'object',
                properties: {
                  ageGroups: { type: 'integer' },
                  registrations: { type: 'integer' },
                  timeRecords: { type: 'integer' },
                },
              },
              warnings: { type: 'array', items: { type: 'string' } },
            },
          },
          400: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const parsed = importEventJson(request.body);
      if (!parsed.ok) throw invalidDocument(parsed.errors);
      const { data } = parsed;

      const problems: string[] = [];
      const ageGroupIds = new Set(data.ageGroups.map((g) => g.id));
      const registrationIds = new Set(data.registrations.map((r) => r.id));
      const seenNumbers = new Set<number>();
      const seenChips = new Set<string>();
      for (const [i, r] of data.registrations.entries()) {
        if (r.ageGroupId !== undefined && !ageGroupIds.has(r.ageGroupId)) {
          problems.push(`registrations[${i}].ageGroupId: unknown age group`);
        }
        if (r.startNumber !== undefined) {
          if (seenNumbers.has(r.startNumber)) {
            problems.push(`registrations[${i}].startNumber: duplicate ${r.startNumber}`);
          }
          seenNumbers.add(r.startNumber);
        }
        if (r.transponderCode !== undefined) {
          if (seenChips.has(r.transponderCode)) {
            problems.push(`registrations[${i}].transponderCode: duplicate "${r.transponderCode}"`);
          }
          seenChips.add(r.transponderCode);
        }
      }
      for (const [i, t] of data.timeRecords.entries()) {
        if (t.registrationId !== undefined && !registrationIds.has(t.registrationId)) {
          problems.push(`timeRecords[${i}].registrationId: unknown registration`);
        }
      }
      if (problems.length > 0) throw invalidDocument(problems);

      const now = ctx.now();
      const eventId = randomUUID();
      const groupIds = new Map(data.ageGroups.map((g) => [g.id, randomUUID()]));
      const regIds = new Map(data.registrations.map((r) => [r.id, randomUUID()]));
      const stationIds = new Map<string, string>();
      for (const t of data.timeRecords) {
        if (t.stationId !== undefined && !stationIds.has(t.stationId)) {
          stationIds.set(t.stationId, randomUUID());
        }
      }
      const event: Event = {
        ...data.event,
        id: eventId,
        ownerId: request.auth?.user.id ?? data.event.ownerId,
        resultsPublished: false,
      };

      await ctx.store.transaction(async (r) => {
        await r.events.insert(event);
        for (const g of data.ageGroups) {
          const ageGroup: AgeGroup = { ...g, id: groupIds.get(g.id) ?? g.id, eventId };
          await r.ageGroups.insert(ageGroup);
        }
        for (const [i, reg] of data.registrations.entries()) {
          await r.registrations.insert({
            ...reg,
            id: regIds.get(reg.id) ?? reg.id,
            eventId,
            ...(reg.ageGroupId !== undefined
              ? { ageGroupId: groupIds.get(reg.ageGroupId) ?? reg.ageGroupId }
              : {}),
            // Keeps the exported order, which is the registration order.
            createdAt: now + i,
          });
        }
        for (const [oldId, id] of stationIds) {
          const station: Station = { id, eventId, name: oldId };
          await r.stations.insert(station);
        }
        for (const t of data.timeRecords) {
          const { auditTrail, ...fields } = t;
          const id = randomUUID();
          const row: TimeRecordRow = {
            ...fields,
            id,
            eventId,
            ...(t.registrationId !== undefined
              ? { registrationId: regIds.get(t.registrationId) ?? t.registrationId }
              : {}),
            ...(t.stationId !== undefined
              ? { stationId: stationIds.get(t.stationId) ?? t.stationId }
              : {}),
          };
          await r.timeRecords.insertIfAbsent(row);
          for (const a of auditTrail) {
            // The file's attribution is not trusted: anyone can write an export by
            // hand, so an imported entry is stamped with the importer and the
            // import time, never with the user/time the file claims (audit forgery).
            // Only the recorded previous value is carried over as history data.
            await r.audit.append({
              id: randomUUID(),
              entity: 'time_record',
              entityId: id,
              action: 'time_record.imported_history',
              previousValue: a.previousValue,
              ...(request.auth?.user.id !== undefined ? { userId: request.auth.user.id } : {}),
              changedAt: now,
            });
          }
        }
        await recalculateResults(r, event);
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: eventId,
            action: 'event.import',
            userId: request.auth?.user.id,
            details: {
              registrations: data.registrations.length,
              timeRecords: data.timeRecords.length,
            },
          },
          r,
        );
      });
      const warnings = data.event.resultsPublished
        ? ['Results were unpublished: the results password is not part of the export.']
        : [];
      return reply.code(201).send({
        event: await toEventView(repos, event),
        imported: {
          ageGroups: data.ageGroups.length,
          registrations: data.registrations.length,
          timeRecords: data.timeRecords.length,
        },
        warnings,
      });
    },
  );
}
