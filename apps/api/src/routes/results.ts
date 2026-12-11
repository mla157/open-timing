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
import { XLSX_CONTENT_TYPE, writeExcelRows } from '../excel.js';
import { HttpError, conflict, errorResponseSchema, notFound } from '../http/errors.js';
import {
  PUBLIC_READ_RATE_LIMIT,
  PUBLIC_READ_WINDOW_MS,
  createFixedWindowRateLimit,
} from '../http/rate-limit.js';
import { formatDocumentDate, languageOf, resolveLocale } from '../http/locale.js';
import { RESULTS_LABELS, createResultsPdf } from '../pdf/results-pdf.js';
import { eventParams, eventSchema } from './schemas.js';

export const ACCESS_PASSWORD_MIN_LENGTH = 8;
export const ACCESS_PASSWORD_MAX_LENGTH = 256;

/** Whether a registration contact can receive email (same shape as the registration check). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  /** Public reads rebuild the result lines per request; bound them per client address. */
  const publicReads = createFixedWindowRateLimit({
    limit: PUBLIC_READ_RATE_LIMIT,
    windowMs: PUBLIC_READ_WINDOW_MS,
    now: ctx.now,
  });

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
        // The scoreboard (roadmap 2.6) and other open result views reload when this changes.
        ctx.bus.publish(event.id, { event: 'results.updated', data: { eventId: event.id } });
        const updated = await repos.events.findById(event.id);
        return { event: await toEventView(repos, updated ?? event) };
      },
    );
  }

  // --- notify participants (roadmap 3.2) --------------------------------------------------

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/results/notify',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary:
          'Email the public results link to every registered participant with an email contact (one mail per address, anonymized registrations skipped). The results must be published.',
        params: eventParams,
        response: {
          200: {
            type: 'object',
            properties: {
              sent: { type: 'integer' },
              skipped: { type: 'integer' },
              failed: { type: 'integer' },
            },
          },
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      if (!event.resultsPublished) {
        throw conflict(
          'results_not_published',
          'Publish the results before notifying the participants.',
        );
      }
      const url = `${ctx.config.publicUrl}/events/${encodeURIComponent(event.id)}/results`;
      const registrations = await repos.registrations.listByEvent(event.id);
      const seen = new Set<string>();
      let sent = 0;
      let skipped = 0;
      let failed = 0;
      for (const registration of registrations) {
        const to = registration.contact.trim();
        if (registration.anonymized || !EMAIL.test(to) || seen.has(to.toLowerCase())) {
          skipped++;
          continue;
        }
        seen.add(to.toLowerCase());
        try {
          await ctx.mailer.send({
            to,
            subject: `Results: ${event.name}`,
            text: [
              `Hello ${registration.firstName},`,
              '',
              `the results of ${event.name} on ${event.date} (${event.location}) are online:`,
              url,
              '',
              'You receive this email because you registered for the event.',
            ].join('\n'),
          });
          sent++;
        } catch (err) {
          failed++;
          // The address is personal data: log the registration and the reason only.
          ctx.log.error(
            {
              registrationId: registration.id,
              reason: err instanceof Error ? err.message : String(err),
            },
            'Results email failed',
          );
        }
      }
      await audit(ctx, {
        entity: 'event',
        entityId: event.id,
        action: 'results.notify',
        userId: request.auth?.user.id,
        details: { sent, skipped, failed },
      });
      return { sent, skipped, failed };
    },
  );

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
    format: 'csv' | 'pdf' | 'xlsx',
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
    '/api/events/:eventId/results.xlsx',
    {
      preHandler: manage,
      schema: {
        tags: ['results'],
        summary:
          'Export the results as an Excel file. Times are formatted at the event resolution in the requested locale (default de).',
        params: eventParams,
        querystring: exportQuery,
        produces: [XLSX_CONTENT_TYPE],
        response: { 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { event, lines } = await exportLines(request, 'xlsx');
      const sheet = [
        [
          'rank',
          'age_group_rank',
          'start_number',
          'first_name',
          'last_name',
          'age_group',
          'gender',
          'status',
          'time',
        ],
        ...lines.map((l) => [
          l.rank?.toString() ?? '',
          l.ageGroupRank?.toString() ?? '',
          l.startNumber?.toString() ?? '',
          l.firstName,
          l.lastName,
          l.ageGroupName ?? '',
          l.gender,
          l.status,
          l.elapsed ?? '',
        ]),
      ];
      return reply
        .type(XLSX_CONTENT_TYPE)
        .header('Content-Disposition', `attachment; filename="results-${event.id}.xlsx"`)
        .send(await writeExcelRows(sheet));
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
      preHandler: publicReads,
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
          429: errorResponseSchema,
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

  // --- participant lookup (roadmap 1.5) ------------------------------------------------------

  app.get<{
    Params: { eventId: string };
    Querystring: { startNumber: string; birthYear: string; locale?: string };
  }>(
    '/api/public/events/:eventId/lookup',
    {
      preHandler: publicReads,
      schema: {
        tags: ['public'],
        summary:
          'Result of one participant by start number. The birth year is the privacy factor: a wrong or missing year answers 404 like an unknown number. Published results only; an access password is required like on the results page. More than 5 failed years per client address in 10 minutes block that address (429).',
        params: eventParams,
        querystring: {
          type: 'object',
          required: ['startNumber', 'birthYear'],
          additionalProperties: false,
          properties: {
            startNumber: { type: 'string', maxLength: 9 },
            birthYear: { type: 'string', maxLength: 4 },
            locale: localeQuery,
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              registrationId: { type: 'string' },
              startNumber: { type: 'integer' },
              name: { type: 'string' },
              rank: { type: 'integer' },
              ageGroup: { type: 'string' },
              ageGroupRank: { type: 'integer' },
              status: { type: 'string' },
              time: { type: 'string' },
              certificateAvailable: { type: 'boolean' },
            },
          },
          401: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
        security: [],
      },
    },
    async (request) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      if (!event.resultsPublished) {
        throw notFound('Event not found.');
      }
      if (!hasResultsAccess(request, event)) throw accessRequired();
      const startNumber = Number(request.query.startNumber);
      const year = request.query.birthYear.trim();
      if (!Number.isInteger(startNumber) || startNumber < 1 || !/^\d{4}$/.test(year)) {
        throw notFound('Event not found.');
      }
      // Wrong birth years count like wrong passwords (the year is the privacy factor): a burst
      // of guesses for one number must not walk through all years (Req 8.4 by analogy).
      const lines = await buildResultLines(
        repos,
        event,
        resolveLocale(request.query.locale, request.headers['accept-language']),
        { abbreviate: event.abbreviateNames === true },
      );
      const line = lines.find((l) => l.startNumber === startNumber);
      if (line === undefined) throw notFound('Event not found.');
      const registration = await repos.registrations.findById(line.registrationId);
      if (registration?.birthDate.slice(0, 4) !== year) {
        const key = `lookup:${request.ip}`;
        await serialized(key, async () => {
          await rejectIfBlocked(ctx, key);
          const after = await ctx.accessLimiter.recordFailure(key);
          if (after.blocked) {
            await audit(ctx, { entity: 'event', entityId: event.id, action: 'lookup.lockout' });
            throw blockedError(ctx, after.blockedUntil);
          }
        });
        throw notFound('Event not found.');
      }
      return {
        registrationId: line.registrationId,
        startNumber,
        name: line.displayName,
        ...(line.rank !== undefined ? { rank: line.rank } : {}),
        ...(line.ageGroupName !== undefined ? { ageGroup: line.ageGroupName } : {}),
        ...(line.ageGroupRank !== undefined ? { ageGroupRank: line.ageGroupRank } : {}),
        status: line.status,
        ...(line.elapsed !== undefined ? { time: line.elapsed } : {}),
        certificateAvailable: event.certificatesEnabled && isCertificateEligible(line),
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
        await rejectIfBlocked(ctx, key);
        if (await checkAccessPassword(event, request.body.password)) return true;
        const after = await ctx.accessLimiter.recordFailure(key);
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

async function rejectIfBlocked(ctx: AppContext, key: string): Promise<void> {
  const status = await ctx.accessLimiter.check(key);
  if (status.blocked) throw blockedError(ctx, status.blockedUntil);
}
