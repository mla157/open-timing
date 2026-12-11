/**
 * Championship series: a set of events whose results are aggregated into one ranking per class
 * (see `docs/spec/series-ranking.md`). Nothing is cached; the ranking is computed on each read.
 */
import { randomUUID } from 'node:crypto';
import { buildSeriesRanking, formatElapsed, type SeriesEntry } from '@open-timing/domain';
import { SERIES_SCORINGS, type Event, type Series, type SeriesScoring } from '@open-timing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { canViewEvent } from '../auth/event-access.js';
import { requireAction, requireAuth } from '../auth/guards.js';
import { hasResultsAccess } from '../auth/results-access.js';
import type { AppContext, AuthContext } from '../context.js';
import type { Repositories } from '../db/repositories.js';
import { abbreviateName } from '../events/results-view.js';
import {
  badRequest,
  errorResponseSchema,
  forbidden,
  notFound,
  unauthorized,
} from '../http/errors.js';
import { resolveLocale } from '../http/locale.js';
import {
  PUBLIC_READ_RATE_LIMIT,
  PUBLIC_READ_WINDOW_MS,
  createFixedWindowRateLimit,
} from '../http/rate-limit.js';

const seriesParams = {
  type: 'object',
  properties: { seriesId: { type: 'string' } },
} as const;

const seriesFields = {
  name: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
  scoring: { type: 'string', enum: [...SERIES_SCORINGS] },
  bestOf: { type: ['integer', 'null'], minimum: 1, maximum: 100 },
  minEvents: { type: 'integer', minimum: 1, maximum: 100 },
} as const;

const seriesSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    ownerId: { type: 'string' },
    name: { type: 'string' },
    scoring: { type: 'string' },
    bestOf: { type: 'integer' },
    minEvents: { type: 'integer' },
  },
} as const;

const eventRefSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    date: { type: 'string' },
    location: { type: 'string' },
  },
} as const;

/** The public series shape: no owner, no identity key, no raw truncated times. */
const publicSeriesSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    scoring: { type: 'string' },
    bestOf: { type: 'integer' },
    minEvents: { type: 'integer' },
  },
} as const;

const publicRankingSchema = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          eventId: { type: 'string' },
          eventName: { type: 'string' },
          eventDate: { type: 'string' },
        },
      },
    },
    participantCount: { type: 'integer' },
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ageGroupName: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                firstName: { type: 'string' },
                lastName: { type: 'string' },
                ageGroupName: { type: 'string' },
                rank: { type: 'integer' },
                points: { type: 'integer' },
                scored: { type: 'integer' },
                cells: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      eventId: { type: 'string' },
                      eventName: { type: 'string' },
                      eventDate: { type: 'string' },
                      status: { type: 'string' },
                      rank: { type: 'integer' },
                      elapsed: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

interface SeriesBody {
  name: string;
  scoring?: SeriesScoring;
  bestOf?: number | null;
  minEvents?: number;
}

/** Administrators manage every series; organizers the ones they own. */
function canManageSeries(auth: AuthContext, series: Pick<Series, 'ownerId'>): boolean {
  const { roles, userId } = auth.principal;
  return roles.includes('administrator') || series.ownerId === userId;
}

function checkScoring(
  scoring: SeriesScoring,
  bestOf: number | null | undefined,
): number | undefined {
  if (scoring === 'sum') {
    if (bestOf !== null && bestOf !== undefined) {
      throw badRequest('invalid_series', 'bestOf only applies to the best_of scoring.');
    }
    return undefined;
  }
  if (bestOf === null || bestOf === undefined) {
    throw badRequest('invalid_series', 'bestOf is required for the best_of scoring.');
  }
  return bestOf;
}

function eventRef(event: Event) {
  return { id: event.id, name: event.name, date: event.date, location: event.location };
}

/**
 * One entry per registration and event of the series. Anonymized registrations are passed
 * along and dropped by the domain function, so the rule lives in one place.
 */
async function seriesEntries(
  repos: Repositories,
  events: readonly Event[],
): Promise<SeriesEntry[]> {
  const entries: SeriesEntry[] = [];
  for (const event of events) {
    const [registrations, results, groups] = await Promise.all([
      repos.registrations.listByEvent(event.id),
      repos.results.listByEvent(event.id),
      repos.ageGroups.listByEvent(event.id),
    ]);
    const byRegistration = new Map(registrations.map((r) => [r.id, r]));
    const groupName = new Map(groups.map((g) => [g.id, g.name]));
    for (const result of results) {
      const reg = byRegistration.get(result.registrationId);
      if (reg === undefined) continue;
      const ageGroupName = reg.ageGroupId !== undefined ? groupName.get(reg.ageGroupId) : undefined;
      entries.push({
        eventId: event.id,
        eventName: event.name,
        eventDate: event.date,
        firstName: reg.firstName,
        lastName: reg.lastName,
        birthDate: reg.birthDate,
        ...(ageGroupName !== undefined ? { ageGroupName } : {}),
        anonymized: reg.anonymized,
        status: result.status,
        ...(result.overallRank !== undefined ? { overallRank: result.overallRank } : {}),
        ...(result.ageGroupRank !== undefined ? { ageGroupRank: result.ageGroupRank } : {}),
        ...(result.elapsedTruncatedMs !== undefined
          ? { elapsedTruncatedMs: result.elapsedTruncatedMs }
          : {}),
      });
    }
  }
  return entries;
}

export function registerSeriesRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('series.manage');
  const publicReads = createFixedWindowRateLimit({
    limit: PUBLIC_READ_RATE_LIMIT,
    windowMs: PUBLIC_READ_WINDOW_MS,
    now: ctx.now,
  });

  async function loadManagedSeries(auth: AuthContext | null, seriesId: string): Promise<Series> {
    if (auth === null) throw unauthorized();
    const series = await repos.series.findById(seriesId);
    if (series === undefined) throw notFound('Series not found.');
    if (!canManageSeries(auth, series)) throw forbidden();
    return series;
  }

  /** The events of a series that still exist and that the caller may view. */
  async function seriesEvents(auth: AuthContext, series: Series): Promise<Event[]> {
    const events: Event[] = [];
    for (const eventId of await repos.seriesEvents.listEventIds(series.id)) {
      const event = await repos.events.findById(eventId);
      if (event !== undefined && canViewEvent(auth, event)) events.push(event);
    }
    return events.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  }

  async function seriesDetail(auth: AuthContext, series: Series, locale: string) {
    const events = await seriesEvents(auth, series);
    const ranking = buildSeriesRanking(await seriesEntries(repos, events), {
      scoring: series.scoring,
      ...(series.bestOf !== undefined ? { bestOf: series.bestOf } : {}),
      minEvents: series.minEvents,
    });
    const resolution = new Map(events.map((e) => [e.id, e.timeResolution]));
    return {
      series,
      events: events.map(eventRef),
      ranking: {
        ...ranking,
        groups: ranking.groups.map((group) => ({
          ...group,
          rows: group.rows.map((row) => ({
            ...row,
            cells: row.cells.map((cell) => {
              const step = resolution.get(cell.eventId);
              return cell.elapsedTruncatedMs !== undefined && step !== undefined
                ? {
                    ...cell,
                    elapsed: formatElapsed(cell.elapsedTruncatedMs, step, locale),
                  }
                : cell;
            }),
          })),
        })),
      },
    };
  }

  /**
   * The public standings of a series: only published events the visitor may access count, so
   * publishing an event is what brings it into the table. Undefined when nothing is public yet
   * — the caller answers 404 like an unknown series. Names are abbreviated when any included
   * event abbreviates them, and identity keys and owners never leave the server.
   */
  async function publicSeriesDetail(request: FastifyRequest, series: Series, locale: string) {
    const events: Event[] = [];
    for (const eventId of await repos.seriesEvents.listEventIds(series.id)) {
      const event = await repos.events.findById(eventId);
      if (event !== undefined && event.resultsPublished && hasResultsAccess(request, event)) {
        events.push(event);
      }
    }
    if (events.length === 0) return undefined;
    events.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

    const ranking = buildSeriesRanking(await seriesEntries(repos, events), {
      scoring: series.scoring,
      ...(series.bestOf !== undefined ? { bestOf: series.bestOf } : {}),
      minEvents: series.minEvents,
    });
    const resolution = new Map(events.map((e) => [e.id, e.timeResolution]));
    const abbreviate = events.some((event) => event.abbreviateNames === true);
    return {
      series: {
        id: series.id,
        name: series.name,
        scoring: series.scoring,
        ...(series.bestOf !== undefined ? { bestOf: series.bestOf } : {}),
        minEvents: series.minEvents,
      },
      events: events.map(eventRef),
      ranking: {
        events: ranking.events,
        participantCount: ranking.participantCount,
        groups: ranking.groups.map((group) => ({
          ...(group.ageGroupName !== undefined ? { ageGroupName: group.ageGroupName } : {}),
          rows: group.rows.map((row) => {
            const display = abbreviate
              ? abbreviateName(row.firstName, row.lastName, false)
              : { first: row.firstName, last: row.lastName };
            return {
              firstName: display.first,
              lastName: display.last,
              ...(row.ageGroupName !== undefined ? { ageGroupName: row.ageGroupName } : {}),
              ...(row.rank !== undefined ? { rank: row.rank } : {}),
              points: row.points,
              scored: row.scored,
              cells: row.cells.map((cell) => {
                const step = resolution.get(cell.eventId);
                return {
                  eventId: cell.eventId,
                  eventName: cell.eventName,
                  eventDate: cell.eventDate,
                  status: cell.status,
                  ...(cell.rank !== undefined ? { rank: cell.rank } : {}),
                  ...(cell.elapsedTruncatedMs !== undefined && step !== undefined
                    ? { elapsed: formatElapsed(cell.elapsedTruncatedMs, step, locale) }
                    : {}),
                };
              }),
            };
          }),
        })),
      },
    };
  }

  // --- series ----------------------------------------------------------------------------

  app.get(
    '/api/series',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'List the visible series: all for administrators, the caller’s own for organizers',
        response: {
          200: {
            type: 'object',
            properties: {
              series: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    ...seriesSchema.properties,
                    eventCount: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      const all = await repos.series.list();
      const visible =
        auth === null
          ? []
          : all.filter(
              (s) => auth.principal.roles.includes('administrator') || s.ownerId === auth.user.id,
            );
      return {
        series: await Promise.all(
          visible.map(async (s) => ({
            ...s,
            eventCount: (await repos.seriesEvents.listEventIds(s.id)).length,
          })),
        ),
      };
    },
  );

  app.post<{ Body: SeriesBody }>(
    '/api/series',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'Create a championship series over several events',
        body: {
          type: 'object',
          required: ['name'],
          additionalProperties: false,
          properties: seriesFields,
        },
        response: {
          201: { type: 'object', properties: { series: seriesSchema } },
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const auth = request.auth;
      if (auth === null) throw forbidden();
      const scoring = request.body.scoring ?? 'sum';
      const bestOf = checkScoring(scoring, request.body.bestOf);
      const series: Series = {
        id: randomUUID(),
        ownerId: auth.user.id,
        name: request.body.name.trim(),
        scoring,
        ...(bestOf !== undefined ? { bestOf } : {}),
        minEvents: request.body.minEvents ?? 1,
      };
      await ctx.store.transaction(async (r) => {
        await r.series.insert(series);
        await audit(
          ctx,
          {
            entity: 'series',
            entityId: series.id,
            action: 'series.create',
            userId: auth.user.id,
            details: { name: series.name },
          },
          r,
        );
      });
      return reply.code(201).send({ series });
    },
  );

  app.get<{ Params: { seriesId: string }; Querystring: { locale?: string } }>(
    '/api/series/:seriesId',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['series'],
        summary:
          'A series with its events and the aggregated ranking. Rows are grouped by age group; DNS, DNF, DSQ and incomplete results are listed but score nothing.',
        params: seriesParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { locale: { type: 'string', maxLength: 35 } },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              series: seriesSchema,
              events: { type: 'array', items: eventRefSchema },
              ranking: {
                type: 'object',
                properties: {
                  events: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        eventId: { type: 'string' },
                        eventName: { type: 'string' },
                        eventDate: { type: 'string' },
                      },
                    },
                  },
                  participantCount: { type: 'integer' },
                  groups: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        ageGroupName: { type: 'string' },
                        rows: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              key: { type: 'string' },
                              firstName: { type: 'string' },
                              lastName: { type: 'string' },
                              ageGroupName: { type: 'string' },
                              rank: { type: 'integer' },
                              points: { type: 'integer' },
                              scored: { type: 'integer' },
                              cells: {
                                type: 'array',
                                items: {
                                  type: 'object',
                                  properties: {
                                    eventId: { type: 'string' },
                                    eventName: { type: 'string' },
                                    eventDate: { type: 'string' },
                                    status: { type: 'string' },
                                    rank: { type: 'integer' },
                                    elapsedTruncatedMs: { type: 'integer' },
                                    elapsed: { type: 'string' },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      const series = await loadManagedSeries(auth, request.params.seriesId);
      if (auth === null) throw forbidden();
      const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
      return seriesDetail(auth, series, locale);
    },
  );

  app.get<{ Params: { seriesId: string }; Querystring: { locale?: string } }>(
    '/api/public/series/:seriesId',
    {
      preHandler: publicReads,
      schema: {
        tags: ['public'],
        summary:
          'Public standings of a series. Only published events the visitor may access are included; without one the series answers 404. Names follow the privacy setting of the included events.',
        params: seriesParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { locale: { type: 'string', maxLength: 35 } },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              series: publicSeriesSchema,
              events: { type: 'array', items: eventRefSchema },
              ranking: publicRankingSchema,
            },
          },
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
        security: [],
      },
    },
    async (request) => {
      const series = await repos.series.findById(request.params.seriesId);
      if (series === undefined) throw notFound('Series not found.');
      const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
      const detail = await publicSeriesDetail(request, series, locale);
      if (detail === undefined) throw notFound('Series not found.');
      return detail;
    },
  );

  app.patch<{ Params: { seriesId: string }; Body: Partial<SeriesBody> }>(
    '/api/series/:seriesId',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'Edit a series. Switching to sum clears bestOf; best_of needs one.',
        params: seriesParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: seriesFields,
        },
        response: {
          200: { type: 'object', properties: { series: seriesSchema } },
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const series = await loadManagedSeries(request.auth, request.params.seriesId);
      const body = request.body;
      const scoring = body.scoring ?? series.scoring;
      const bestOf = checkScoring(
        scoring,
        body.bestOf ?? (scoring === 'sum' ? null : series.bestOf),
      );
      const patch: Parameters<typeof repos.series.update>[1] = {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.scoring !== undefined ? { scoring } : {}),
        ...(body.minEvents !== undefined ? { minEvents: body.minEvents } : {}),
        // null clears the column.
        ...(scoring !== series.scoring || bestOf !== series.bestOf
          ? { bestOf: bestOf ?? null }
          : {}),
      };
      await ctx.store.transaction(async (r) => {
        await r.series.update(series.id, patch);
        await audit(
          ctx,
          {
            entity: 'series',
            entityId: series.id,
            action: 'series.update',
            userId: request.auth?.user.id,
            details: { fields: Object.keys(patch) },
          },
          r,
        );
      });
      const updated = await repos.series.findById(series.id);
      return { series: updated ?? series };
    },
  );

  app.delete<{ Params: { seriesId: string } }>(
    '/api/series/:seriesId',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'Delete a series; its events stay untouched',
        params: seriesParams,
        response: {
          204: { type: 'null' },
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const series = await loadManagedSeries(request.auth, request.params.seriesId);
      await ctx.store.transaction(async (r) => {
        await r.series.delete(series.id);
        await audit(
          ctx,
          {
            entity: 'series',
            entityId: series.id,
            action: 'series.delete',
            userId: request.auth?.user.id,
            details: { name: series.name },
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );

  // --- events of a series ------------------------------------------------------------------

  app.post<{ Params: { seriesId: string }; Body: { eventId: string } }>(
    '/api/series/:seriesId/events',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'Add an event to the series (only events the caller may view)',
        params: seriesParams,
        body: {
          type: 'object',
          required: ['eventId'],
          additionalProperties: false,
          properties: { eventId: { type: 'string' } },
        },
        response: {
          204: { type: 'null' },
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const auth = request.auth;
      if (auth === null) throw forbidden();
      const series = await loadManagedSeries(auth, request.params.seriesId);
      const event = await repos.events.findById(request.body.eventId);
      if (event === undefined) throw notFound('Event not found.');
      if (!canViewEvent(auth, event)) throw forbidden();
      await ctx.store.transaction(async (r) => {
        await r.seriesEvents.add(series.id, event.id);
        await audit(
          ctx,
          {
            entity: 'series',
            entityId: series.id,
            action: 'series.event.add',
            userId: auth.user.id,
            details: { eventId: event.id },
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { seriesId: string; eventId: string } }>(
    '/api/series/:seriesId/events/:eventId',
    {
      preHandler: manage,
      schema: {
        tags: ['series'],
        summary: 'Remove an event from the series',
        params: {
          type: 'object',
          properties: { seriesId: { type: 'string' }, eventId: { type: 'string' } },
        },
        response: {
          204: { type: 'null' },
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const series = await loadManagedSeries(request.auth, request.params.seriesId);
      await ctx.store.transaction(async (r) => {
        const removed = await r.seriesEvents.remove(series.id, request.params.eventId);
        if (!removed) throw notFound('The event is not part of the series.');
        await audit(
          ctx,
          {
            entity: 'series',
            entityId: series.id,
            action: 'series.event.remove',
            userId: request.auth?.user.id,
            details: { eventId: request.params.eventId },
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );
}
