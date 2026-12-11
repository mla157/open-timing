/** Start list generation and regeneration (Req 2.6, 4.4, 4.8, 4.9). */
import { generateStartList, type StartListOrder } from '@open-timing/domain';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent, loadViewableEvent } from '../auth/event-access.js';
import { requireAction, requireAuth } from '../auth/guards.js';
import { accessRequired, hasResultsAccess } from '../auth/results-access.js';
import type { AppContext } from '../context.js';
import { createRepositories, type RegistrationRow } from '../db/repositories.js';
import { lockEvent } from '../events/registration-service.js';
import { abbreviateName } from '../events/results-view.js';
import { badRequest, errorResponseSchema, notFound } from '../http/errors.js';
import {
  PUBLIC_READ_RATE_LIMIT,
  PUBLIC_READ_WINDOW_MS,
  createFixedWindowRateLimit,
} from '../http/rate-limit.js';
import { eventParams } from './schemas.js';

interface GenerateBody {
  order: StartListOrder;
  /** Epoch ms of the first start. Needed when no registration has a start time yet. */
  firstStartTime?: number;
  firstStartNumber?: number;
  /** Overrides the event's start interval, ms. */
  startInterval?: number;
  manualOrder?: string[];
}

const entrySchema = {
  type: 'object',
  properties: {
    registrationId: { type: 'string' },
    startNumber: { type: 'integer' },
    startTime: { type: 'integer' },
    firstName: { type: 'string' },
    lastName: { type: 'string' },
    ageGroupId: { type: 'string' },
    participationStatus: { type: 'string' },
    transponderCode: { type: 'string' },
  },
} as const;

function toEntry(r: RegistrationRow) {
  return {
    registrationId: r.id,
    ...(r.startNumber !== undefined ? { startNumber: r.startNumber } : {}),
    ...(r.startTime !== undefined ? { startTime: r.startTime } : {}),
    firstName: r.firstName,
    lastName: r.lastName,
    ...(r.ageGroupId !== undefined ? { ageGroupId: r.ageGroupId } : {}),
    participationStatus: r.participationStatus,
    ...(r.transponderCode !== undefined ? { transponderCode: r.transponderCode } : {}),
  };
}

function sortedEntries(rows: readonly RegistrationRow[]) {
  return rows
    .filter((r) => r.startNumber !== undefined)
    .sort((a, b) => (a.startNumber ?? 0) - (b.startNumber ?? 0))
    .map(toEntry);
}

const publicEntrySchema = {
  type: 'object',
  properties: {
    startNumber: { type: 'integer' },
    name: { type: 'string' },
    ageGroup: { type: 'string' },
    startTime: { type: 'integer' },
  },
} as const;

const publicStartListSchema = {
  type: 'object',
  properties: {
    event: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        date: { type: 'string' },
        location: { type: 'string' },
        hasAccessPassword: { type: 'boolean' },
      },
    },
    entries: { type: 'array', items: publicEntrySchema },
  },
} as const;

export function registerStartListRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const publicReads = createFixedWindowRateLimit({
    limit: PUBLIC_READ_RATE_LIMIT,
    windowMs: PUBLIC_READ_WINDOW_MS,
    now: ctx.now,
  });

  /**
   * The public start list: start number, (abbreviated) name, age group and start time. It never
   * carries contact data, birth dates or transponders. Like the public results, an event with an
   * access password asks for it first.
   */
  app.get<{ Params: { eventId: string } }>(
    '/api/public/events/:eventId/start-list',
    {
      preHandler: publicReads,
      schema: {
        tags: ['public'],
        summary:
          'Start list with start numbers, names, age groups and start times. Honors abbreviated names; an event with an access password needs it first (401).',
        security: [],
        params: eventParams,
        response: {
          200: publicStartListSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      if (!hasResultsAccess(request, event)) throw accessRequired();
      const [rows, groups] = await Promise.all([
        repos.registrations.listByEvent(event.id),
        repos.ageGroups.listByEvent(event.id),
      ]);
      const groupName = new Map(groups.map((g) => [g.id, g.name]));
      const entries = rows
        .filter((r) => r.startNumber !== undefined)
        .sort((a, b) => (a.startNumber ?? 0) - (b.startNumber ?? 0))
        .map((r) => {
          const shown = event.abbreviateNames
            ? abbreviateName(r.firstName, r.lastName, r.anonymized)
            : { first: r.firstName, last: r.lastName };
          const group = groupName.get(r.ageGroupId ?? '');
          return {
            startNumber: r.startNumber,
            name: `${shown.first} ${shown.last}`.trim(),
            ...(group !== undefined ? { ageGroup: group } : {}),
            ...(r.startTime !== undefined ? { startTime: r.startTime } : {}),
          };
        });
      return {
        event: {
          id: event.id,
          name: event.name,
          date: event.date,
          location: event.location,
          hasAccessPassword: event.accessPasswordHash !== undefined,
        },
        entries,
      };
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/start-list',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['start list'],
        summary: 'The start list ordered by start number (organizers and granted timekeepers)',
        params: eventParams,
        response: {
          200: {
            type: 'object',
            properties: { startList: { type: 'array', items: entrySchema } },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      return { startList: sortedEntries(await repos.registrations.listByEvent(event.id)) };
    },
  );

  app.post<{ Params: { eventId: string }; Body: GenerateBody }>(
    '/api/events/:eventId/start-list',
    {
      preHandler: requireAction('registration.manage'),
      schema: {
        tags: ['start list'],
        summary:
          'Generate or regenerate the start list. Only registrations without start number and start time receive one; existing assignments stay unchanged.',
        params: eventParams,
        body: {
          type: 'object',
          required: ['order'],
          additionalProperties: false,
          properties: {
            order: { type: 'string', enum: ['random', 'registration_time', 'manual'] },
            firstStartTime: { type: 'integer', minimum: 0 },
            firstStartNumber: { type: 'integer', minimum: 1 },
            startInterval: { type: 'integer', minimum: 1 },
            manualOrder: { type: 'array', items: { type: 'string' }, maxItems: 100000 },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              assigned: { type: 'integer' },
              startList: { type: 'array', items: entrySchema },
            },
          },
          400: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const body = request.body;
      const startInterval = body.startInterval ?? event.startInterval;
      if (startInterval === undefined) {
        throw badRequest(
          'start_interval_required',
          'Set a start interval on the event or pass startInterval.',
        );
      }
      const result = await ctx.store.db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const r = createRepositories(tx);
        const before = await r.registrations.listByEvent(event.id);
        const isAssigned = (x: RegistrationRow): boolean =>
          x.startNumber !== undefined && x.startTime !== undefined;
        const anyAssigned = before.some(isAssigned);
        if (!anyAssigned && body.firstStartTime === undefined) {
          throw badRequest(
            'first_start_time_required',
            'Pass firstStartTime: no registration has a start time yet.',
          );
        }
        const generated = generateStartList(before, {
          order: body.order,
          startInterval,
          firstStartTime: body.firstStartTime ?? 0,
          ...(body.firstStartNumber !== undefined
            ? { firstStartNumber: body.firstStartNumber }
            : {}),
          ...(body.manualOrder !== undefined ? { manualOrder: body.manualOrder } : {}),
        });
        const changed = generated.filter((g, i) => g !== before[i]);
        // Release numbers held by half-assigned registrations first, so that reusing one
        // for another registration cannot hit the unique constraint mid-way.
        for (const g of changed) await r.registrations.update(g.id, { startNumber: null });
        for (const g of changed) {
          await r.registrations.update(g.id, {
            startNumber: g.startNumber ?? null,
            startTime: g.startTime ?? null,
          });
        }
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'start_list.generate',
            userId: request.auth?.user.id,
            details: { order: body.order, assigned: changed.length },
          },
          r,
        );
        return { assigned: changed.length, rows: generated };
      });
      return { assigned: result.assigned, startList: sortedEntries(result.rows) };
    },
  );
}
