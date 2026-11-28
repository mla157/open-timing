/**
 * Results publishing, the public results page, the results access password and exports
 * (Req 7.4-7.7, 7.9, 8, 19.8).
 */
import { Buffer } from 'node:buffer';
import type { Event } from '@open-timing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import { hashPassword } from '../auth/passwords.js';
import {
  accessRequired,
  checkAccessPassword,
  grantResultsAccess,
  hasResultsAccess,
} from '../auth/results-access.js';
import type { AppContext } from '../context.js';
import {
  buildResultLines,
  isCertificateEligible,
  sortByAgeGroupRank,
  type ResultLine,
} from '../events/results-view.js';
import { toEventView } from '../events/service.js';
import { HttpError, errorResponseSchema, notFound } from '../http/errors.js';
import { formatDocumentDate, languageOf, resolveLocale } from '../http/locale.js';
import { RESULTS_LABELS, createResultsPdf } from '../pdf/results-pdf.js';
import { eventParams, eventSchema } from './schemas.js';

export const ACCESS_PASSWORD_MIN_LENGTH = 4;
export const ACCESS_PASSWORD_MAX_LENGTH = 256;

const localeQuery = { type: 'string', maxLength: 35 } as const;

const publicResultsSchema = {
  type: 'object',
  properties: {
    /** `not_published` is the "not yet published" state (Req 8.7). */
    state: { type: 'string', enum: ['not_published', 'published'] },
    event: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        date: { type: 'string' },
        location: { type: 'string' },
        timeResolution: { type: 'string' },
        certificatesEnabled: { type: 'boolean' },
        abbreviateNames: { type: 'boolean' },
        hasAccessPassword: { type: 'boolean' },
      },
    },
    locale: { type: 'string' },
    ageGroups: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, name: { type: 'string' } },
      },
    },
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          registrationId: { type: 'string' },
          rank: { type: 'integer' },
          ageGroupRank: { type: 'integer' },
          startNumber: { type: 'integer' },
          name: { type: 'string' },
          ageGroupId: { type: 'string' },
          ageGroup: { type: 'string' },
          status: { type: 'string' },
          elapsed: { type: 'string' },
          certificateAvailable: { type: 'boolean' },
        },
      },
    },
  },
} as const;

function csvCell(value: string, protectFormula = false): string {
  // Names are free text; keep spreadsheets from evaluating them as formulas.
  const safe = protectFormula && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function resultsCsv(lines: readonly ResultLine[]): string {
  const rows = [
    ['rank', 'age_group_rank', 'start_number', 'first_name', 'last_name', 'age_group', 'gender']
      .concat(['status', 'time'])
      .join(','),
  ];
  for (const l of lines) {
    rows.push(
      [
        l.rank?.toString() ?? '',
        l.ageGroupRank?.toString() ?? '',
        l.startNumber?.toString() ?? '',
        csvCell(l.firstName, true),
        csvCell(l.lastName, true),
        csvCell(l.ageGroupName ?? '', true),
        l.gender,
        l.status,
        csvCell(l.elapsed ?? ''),
      ].join(','),
    );
  }
  return rows.join('\r\n') + '\r\n';
}

export function registerResultsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('results.manage');
  const eventResponse = { type: 'object', properties: { event: eventSchema } } as const;
  const managed = { 200: eventResponse, 403: errorResponseSchema, 404: errorResponseSchema };
  /** Pending password attempts per client address, see `serialized`. */
  const attemptQueues = new Map<string, Promise<undefined>>();

  // --- publishing (Req 7.4, 7.5) -----------------------------------------------------------

  for (const publish of [true, false]) {
    app.post<{ Params: { eventId: string } }>(
      `/api/events/:eventId/results/${publish ? 'publish' : 'unpublish'}`,
      {
        preHandler: manage,
        schema: {
          tags: ['results'],
          summary: publish
            ? 'Publish the results at the public results URL'
            : 'Unpublish the results; the public page shows "not yet published"',
          params: eventParams,
          response: managed,
        },
      },
      async (request) => {
        const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
        await ctx.store.transaction(async (r) => {
          await r.events.update(event.id, { resultsPublished: publish });
          await audit(
            ctx,
            {
              entity: 'event',
              entityId: event.id,
              action: publish ? 'results.publish' : 'results.unpublish',
              userId: request.auth?.user.id,
            },
            r,
          );
        });
        const updated = await repos.events.findById(event.id);
        return { event: await toEventView(repos, updated ?? event) };
      },
    );
  }

  // --- access password (Req 8.1, 8.5, 8.6) -------------------------------------------------

  app.put<{ Params: { eventId: string }; Body: { password: string } }>(
    '/api/events/:eventId/access-password',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary:
          'Set or replace the results access password. Stored only as a salted Argon2id hash; sessions that had access lose it.',
        params: eventParams,
        body: {
          type: 'object',
          required: ['password'],
          additionalProperties: false,
          properties: {
            password: {
              type: 'string',
              minLength: ACCESS_PASSWORD_MIN_LENGTH,
              maxLength: ACCESS_PASSWORD_MAX_LENGTH,
            },
          },
        },
        response: managed,
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const accessPasswordHash = await hashPassword(request.body.password);
      await ctx.store.transaction(async (r) => {
        await r.events.update(event.id, { accessPasswordHash });
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'results.access_password.set',
            userId: request.auth?.user.id,
          },
          r,
        );
      });
      const updated = await repos.events.findById(event.id);
      return { event: await toEventView(repos, updated ?? event) };
    },
  );

  app.delete<{ Params: { eventId: string } }>(
    '/api/events/:eventId/access-password',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary: 'Remove the results access password; published results become public',
        params: eventParams,
        response: managed,
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      await ctx.store.transaction(async (r) => {
        await r.events.update(event.id, { accessPasswordHash: null });
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'results.access_password.remove',
            userId: request.auth?.user.id,
          },
          r,
        );
      });
      const updated = await repos.events.findById(event.id);
      return { event: await toEventView(repos, updated ?? event) };
    },
  );

  // --- exports (Req 7.7, 19.8) -------------------------------------------------------------

  const exportQuery = {
    type: 'object',
    additionalProperties: false,
    properties: { locale: localeQuery },
  } as const;

  async function exportLines(
    request: FastifyRequest<{ Params: { eventId: string }; Querystring: { locale?: string } }>,
    format: 'csv' | 'pdf',
  ): Promise<{ event: Event; locale: string; lines: ResultLine[] }> {
    const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
    const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
    // Organizers export the full names; abbreviation applies to the public page only.
    const lines = await buildResultLines(repos, event, locale, { abbreviate: false });
    await audit(ctx, {
      entity: 'event',
      entityId: event.id,
      action: `results.export.${format}`,
      userId: request.auth?.user.id,
    });
    return { event, locale, lines };
  }

  app.get<{ Params: { eventId: string }; Querystring: { locale?: string } }>(
    '/api/events/:eventId/results.csv',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary:
          'Export the results as CSV. Times are formatted at the event resolution in the requested locale (default de).',
        params: eventParams,
        querystring: exportQuery,
        response: { 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { event, lines } = await exportLines(request, 'csv');
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="results-${event.id}.csv"`)
        .send(resultsCsv(lines));
    },
  );

  app.get<{ Params: { eventId: string }; Querystring: { locale?: string } }>(
    '/api/events/:eventId/results.pdf',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary:
          'Export the results as PDF. Times are formatted at the event resolution in the requested locale (default de).',
        params: eventParams,
        querystring: exportQuery,
        response: { 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { event, locale, lines } = await exportLines(request, 'pdf');
      const labels = languageOf(locale) === 'en' ? RESULTS_LABELS.en : RESULTS_LABELS.de;
      const pdf = await createResultsPdf(
        { ...event, date: formatDocumentDate(event.date, locale) },
        lines,
        labels,
      );
      return reply
        .type('application/pdf')
        .header('Content-Disposition', `attachment; filename="results-${event.id}.pdf"`)
        .send(Buffer.from(pdf));
    },
  );

  // --- public results page (Req 7.4-7.6, 7.9, 8) -------------------------------------------

  app.get<{
    Params: { eventId: string };
    Querystring: { ageGroupId?: string; locale?: string };
  }>(
    '/api/public/events/:eventId/results',
    {
      schema: {
        tags: ['public'],
        summary:
          'Published results, filterable by age group. Unpublished events return state "not_published" (also with an access password). With an access password and no access: 401 access_password_required.',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { ageGroupId: { type: 'string', maxLength: 100 }, locale: localeQuery },
        },
        response: {
          200: publicResultsSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
        security: [],
      },
    },
    async (request) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      if (!event.resultsPublished) return { state: 'not_published' as const };
      if (!hasResultsAccess(request, event)) throw accessRequired();
      const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
      const abbreviate = event.abbreviateNames === true;
      const all = await buildResultLines(repos, event, locale, { abbreviate });
      const groups = await repos.ageGroups.listByEvent(event.id);
      const filterId = request.query.ageGroupId;
      if (filterId !== undefined && !groups.some((g) => g.id === filterId)) {
        throw notFound('Age group not found.');
      }
      const lines =
        filterId === undefined
          ? all
          : sortByAgeGroupRank(all.filter((l) => l.ageGroupId === filterId));
      return {
        state: 'published' as const,
        event: {
          id: event.id,
          name: event.name,
          date: event.date,
          location: event.location,
          timeResolution: event.timeResolution,
          certificatesEnabled: event.certificatesEnabled,
          abbreviateNames: abbreviate,
          hasAccessPassword: event.accessPasswordHash !== undefined,
        },
        locale,
        ageGroups: groups.map((g) => ({ id: g.id, name: g.name })),
        results: lines.map((l) => ({
          registrationId: l.registrationId,
          ...(l.rank !== undefined ? { rank: l.rank } : {}),
          ...(l.ageGroupRank !== undefined ? { ageGroupRank: l.ageGroupRank } : {}),
          ...(l.startNumber !== undefined ? { startNumber: l.startNumber } : {}),
          name: l.displayName,
          ...(l.ageGroupId !== undefined ? { ageGroupId: l.ageGroupId } : {}),
          ...(l.ageGroupName !== undefined ? { ageGroup: l.ageGroupName } : {}),
          status: l.status,
          ...(l.elapsed !== undefined ? { elapsed: l.elapsed } : {}),
          certificateAvailable: event.certificatesEnabled && isCertificateEligible(l),
        })),
      };
    },
  );

  app.post<{ Params: { eventId: string }; Body: { password: string } }>(
    '/api/public/events/:eventId/access',
    {
      schema: {
        tags: ['public'],
        summary:
          'Enter the results access password. Grants access for the browser session (cookie). More than 5 failures per client address in 10 minutes block that address for 10 minutes (429).',
        params: eventParams,
        body: {
          type: 'object',
          required: ['password'],
          additionalProperties: false,
          properties: { password: { type: 'string', maxLength: ACCESS_PASSWORD_MAX_LENGTH } },
        },
        response: {
          204: { type: 'null' },
          401: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
        security: [],
      },
    },
    async (request, reply) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      const hash = event.accessPasswordHash;
      if (hash === undefined) return reply.code(204).send();

      // Check, verify and count run one after the other per client address. Otherwise a burst of
      // parallel guesses would all pass the check before the first failure is counted (Req 8.4).
      // A correct password does not clear the failures: that would let a visitor who knows one
      // password reset the counter while guessing another (Req 8.4 counts incorrect attempts).
      const key = `results-access:${request.ip}`;
      const correct = await serialized(key, async () => {
        rejectIfBlocked(ctx, key);
        if (await checkAccessPassword(event, request.body.password)) return true;
        const after = ctx.accessLimiter.recordFailure(key);
        if (after.blocked) {
          // No client address in the entry: it is personal data and not needed to audit.
          await audit(ctx, {
            entity: 'event',
            entityId: event.id,
            action: 'results.access.lockout',
          });
          throw blockedError(ctx, after.blockedUntil);
        }
        return false;
      });
      // Generic: never says what the password is or how close the guess was (Req 8.3).
      if (!correct) {
        throw new HttpError(401, 'invalid_access_password', 'The access password is incorrect.');
      }
      grantResultsAccess(ctx, reply, event, hash);
      return reply.code(204).send();
    },
  );

  /** Runs `fn` once every earlier call with the same key has finished. */
  function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (attemptQueues.get(key) ?? Promise.resolve()).then(fn);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    attemptQueues.set(key, tail);
    void tail.then(() => {
      if (attemptQueues.get(key) === tail) attemptQueues.delete(key);
    });
    return run;
  }
}

function blockedError(ctx: AppContext, blockedUntil: number | undefined): HttpError {
  const seconds = Math.max(1, Math.ceil(((blockedUntil ?? ctx.now()) - ctx.now()) / 1000));
  return new HttpError(429, 'too_many_attempts', 'Too many incorrect attempts. Try again later.', {
    'Retry-After': String(seconds),
  });
}

function rejectIfBlocked(ctx: AppContext, key: string): void {
  const status = ctx.accessLimiter.check(key);
  if (status.blocked) throw blockedError(ctx, status.blockedUntil);
}
