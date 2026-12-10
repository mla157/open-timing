/**
 * Operations dashboard (administrators): version, database size, row counts, the last upload of
 * every station and the open live streams. Read-only and cheap enough to open during an event.
 */
import type { FastifyInstance } from 'fastify';
import { requireAction } from '../auth/guards.js';
import { listBackups, type BackupInfo } from '../backup.js';
import type { AppContext } from '../context.js';
import { errorResponseSchema } from '../http/errors.js';
import { readApiVersion } from '../version.js';

export interface OpsStation {
  id: string;
  name: string;
  eventId: string;
  eventName: string;
  /** Server time of the newest record of the station; undefined when it has none yet. */
  lastUploadAt?: number;
}

export interface OpsStatus {
  version: string;
  uptimeSeconds: number;
  database: { dialect: 'sqlite' | 'postgres'; sizeBytes: number };
  counts: {
    users: number;
    events: number;
    registrations: number;
    timeRecords: number;
    auditEntries: number;
  };
  stations: OpsStation[];
  sse: { subscribers: number; byEvent: Record<string, number> };
  backups: BackupInfo[];
}

async function databaseSize(ctx: AppContext): Promise<number> {
  const { db } = ctx.store;
  const rows =
    db.dialect === 'postgres'
      ? await db.all<{ size: number | string }>(
          'SELECT pg_database_size(current_database()) AS size',
        )
      : await db.all<{ size: number | string }>(
          'SELECT page_count * page_size AS size FROM pragma_page_count(), pragma_page_size()',
        );
  return Number(rows[0]?.size ?? 0);
}

async function collectOpsStatus(ctx: AppContext): Promise<OpsStatus> {
  const { db } = ctx.store;
  const counts = await db.all<{
    users: number | string;
    events: number | string;
    registrations: number | string;
    timeRecords: number | string;
    auditEntries: number | string;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM users) AS "users",
       (SELECT COUNT(*) FROM events) AS "events",
       (SELECT COUNT(*) FROM registrations) AS "registrations",
       (SELECT COUNT(*) FROM time_records WHERE deleted = 0) AS "timeRecords",
       (SELECT COUNT(*) FROM audit_entries) AS "auditEntries"`,
  );
  const stationRows = await db.all<{
    id: string;
    name: string;
    eventId: string;
    eventName: string;
    lastUploadAt: number | null;
  }>(
    `SELECT s.id AS "id", s.name AS "name", s.event_id AS "eventId", e.name AS "eventName",
            MAX(r.server_received_at) AS "lastUploadAt"
       FROM stations s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN time_records r ON r.station_id = s.id AND r.deleted = 0
      GROUP BY s.id, s.name, s.event_id, e.name
      ORDER BY "lastUploadAt" DESC, s.name`,
  );
  const row = counts[0];
  return {
    version: readApiVersion(),
    uptimeSeconds: Math.round(process.uptime()),
    database: { dialect: db.dialect, sizeBytes: await databaseSize(ctx) },
    counts: {
      users: Number(row?.users ?? 0),
      events: Number(row?.events ?? 0),
      registrations: Number(row?.registrations ?? 0),
      timeRecords: Number(row?.timeRecords ?? 0),
      auditEntries: Number(row?.auditEntries ?? 0),
    },
    stations: stationRows.map((station) => ({
      id: station.id,
      name: station.name,
      eventId: station.eventId,
      eventName: station.eventName,
      ...(station.lastUploadAt !== null ? { lastUploadAt: Number(station.lastUploadAt) } : {}),
    })),
    sse: { subscribers: ctx.bus.subscriberCount(), byEvent: ctx.bus.subscriberCounts() },
    backups: listBackups(ctx.config.dataDir),
  };
}

export function registerOpsRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get(
    '/api/ops',
    {
      preHandler: requireAction('user.manage'),
      schema: {
        tags: ['platform'],
        summary: 'Operations dashboard data (administrator)',
        response: {
          200: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              uptimeSeconds: { type: 'integer' },
              database: {
                type: 'object',
                properties: {
                  dialect: { type: 'string', enum: ['sqlite', 'postgres'] },
                  sizeBytes: { type: 'integer' },
                },
              },
              counts: {
                type: 'object',
                properties: {
                  users: { type: 'integer' },
                  events: { type: 'integer' },
                  registrations: { type: 'integer' },
                  timeRecords: { type: 'integer' },
                  auditEntries: { type: 'integer' },
                },
              },
              stations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    eventId: { type: 'string' },
                    eventName: { type: 'string' },
                    lastUploadAt: { type: 'integer' },
                  },
                },
              },
              sse: {
                type: 'object',
                properties: {
                  subscribers: { type: 'integer' },
                  byEvent: { type: 'object', additionalProperties: { type: 'integer' } },
                },
              },
              backups: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    filename: { type: 'string' },
                    createdAt: { type: 'integer' },
                    sizeBytes: { type: 'integer' },
                    format: { type: 'string', enum: ['sqlite', 'json'] },
                  },
                },
              },
            },
          },
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    () => collectOpsStatus(ctx),
  );
}
