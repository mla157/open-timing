/** Events and age groups (Req 2.1-2.5, 3.1-3.6, 19.1, 19.2). */
import { randomUUID } from 'node:crypto';
import {
  applyEventDefaults,
  findAgeGroupOverlaps,
  validateAgeGroupRange,
} from '@open-timing/domain';
import {
  AGE_BASES,
  CERTIFICATE_LAYOUTS,
  EVENT_TYPES,
  GENDER_FILTERS,
  TIME_RESOLUTIONS,
  type AgeBasis,
  type AgeGroup,
  type CertificateLayout,
  type Event,
  type EventTemplate,
  type EventType,
  type GenderFilter,
  type TimeResolution,
} from '@open-timing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { canViewEvent, loadManagedEvent, loadViewableEvent } from '../auth/event-access.js';
import { requireAction, requireAuth } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import type { Repositories } from '../db/repositories.js';
import { AGE_GROUP_TEMPLATES, findTemplate } from '../events/age-group-templates.js';
import { settingsFromEvent } from '../events/event-templates.js';
import { eventTransaction, recalculateEventResults } from '../events/results-service.js';
import { reassignAgeGroups, toEventView } from '../events/service.js';
import { HttpError, errorResponseSchema, notFound } from '../http/errors.js';
import { CERTIFICATE_PLACEHOLDERS, MAX_TEMPLATE_LENGTH } from '../pdf/certificate-pdf.js';
import { ageGroupSchema, eventParams, eventSchema } from './schemas.js';

export const DEFAULT_PRIVACY_NOTICE =
  'Your personal data (name, birth date, gender and contact) is used only to organise this event ' +
  'and to publish its results. You can ask the organizer to delete or anonymize it.';
export const DEFAULT_SYNC_THRESHOLD_MS = 100;

const eventFields = {
  name: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
  date: { type: 'string', format: 'date' },
  location: { type: 'string', maxLength: 200 },
  registrationDeadline: { type: 'integer', minimum: 0 },
  registrationOpen: { type: 'boolean' },
  type: { type: 'string', enum: [...EVENT_TYPES] },
  ageBasis: { type: 'string', enum: [...AGE_BASES] },
  timeResolution: { type: 'string', enum: [...TIME_RESOLUTIONS] },
  syncThresholdMs: { type: 'integer', minimum: 0 },
  certificatesEnabled: { type: 'boolean' },
  abbreviateNames: { type: 'boolean' },
  emailConfirmationEnabled: { type: 'boolean' },
  privacyNotice: { type: 'string', maxLength: 5000 },
} as const;

const createBodySchema = {
  type: 'object',
  required: ['name', 'date', 'location', 'registrationDeadline'],
  additionalProperties: false,
  properties: {
    ...eventFields,
    participantLimit: { type: 'integer', minimum: 1 },
    startInterval: { type: 'integer', minimum: 1 },
    maxRecordsPerNumber: { type: 'integer', minimum: 1 },
    transponderIntervalMs: { type: 'integer', minimum: 0 },
    transponderCodeLength: { type: 'integer', minimum: 1, maximum: 100 },
    templateId: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

const nullableInt = (minimum: number) => ({ type: ['integer', 'null'], minimum }) as const;
const patchBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    ...eventFields,
    certificateTemplate: {
      type: ['string', 'null'],
      maxLength: MAX_TEMPLATE_LENGTH,
      description:
        'Certificate text; null restores the default. A line starting with "# " is a heading. ' +
        `Placeholders: ${CERTIFICATE_PLACEHOLDERS.map((p) => `{${p}}`).join(' ')}.`,
    },
    certificateLayout: {
      type: ['string', 'null'],
      enum: [...CERTIFICATE_LAYOUTS, null],
      description: 'Orientation of the certificate PDF; null restores the default (landscape).',
    },
    participantLimit: nullableInt(1),
    startInterval: nullableInt(1),
    maxRecordsPerNumber: nullableInt(1),
    transponderIntervalMs: nullableInt(0),
    transponderCodeLength: { type: ['integer', 'null'], minimum: 1, maximum: 100 },
  },
} as const;

interface EventBody {
  name: string;
  date: string;
  location: string;
  registrationDeadline: number;
  registrationOpen?: boolean;
  type?: EventType;
  ageBasis?: AgeBasis;
  timeResolution?: TimeResolution;
  syncThresholdMs?: number;
  certificatesEnabled?: boolean;
  abbreviateNames?: boolean;
  emailConfirmationEnabled?: boolean;
  privacyNotice?: string;
  participantLimit?: number;
  startInterval?: number;
  maxRecordsPerNumber?: number;
  transponderIntervalMs?: number;
  transponderCodeLength?: number;
  /** Copies the settings and age groups of a saved template into the new event (roadmap 4.6). */
  templateId?: string;
}
type NullableKeys =
  | 'participantLimit'
  | 'startInterval'
  | 'maxRecordsPerNumber'
  | 'transponderIntervalMs'
  | 'transponderCodeLength';
type EventPatchBody = Partial<Omit<EventBody, NullableKeys>> & {
  [K in NullableKeys]?: number | null;
} & { certificateTemplate?: string | null; certificateLayout?: CertificateLayout | null };

interface AgeGroupBody {
  name: string;
  genderFilter: GenderFilter;
  minValue: number;
  maxValue: number;
  /** Set to save despite an overlap with another group of the same gender filter (Req 3.3). */
  confirmOverlap?: boolean;
}

const ageGroupFields = {
  name: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
  genderFilter: { type: 'string', enum: [...GENDER_FILTERS] },
  minValue: { type: 'integer', minimum: 0, maximum: 3000 },
  maxValue: { type: 'integer', minimum: 0, maximum: 3000 },
  confirmOverlap: { type: 'boolean' },
} as const;

const overlapConflictSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
    overlaps: { type: 'array', items: ageGroupSchema },
  },
} as const;

function rangeError(): HttpError {
  return new HttpError(400, 'validation_error', 'The request is invalid.', {}, [
    { field: 'minValue', message: 'must not be greater than maxValue' },
  ]);
}

/** Existing groups that overlap the candidate (same gender filter, intersecting range). */
async function overlapsWith(
  repos: Repositories,
  eventId: string,
  candidate: Pick<AgeGroup, 'genderFilter' | 'minValue' | 'maxValue'>,
  excludeId?: string,
): Promise<AgeGroup[]> {
  const existing = (await repos.ageGroups.listByEvent(eventId)).filter((g) => g.id !== excludeId);
  const probe = { id: '\u0000candidate', ...candidate };
  const ids = new Set(
    findAgeGroupOverlaps([...existing, probe])
      .filter(([a, b]) => a.id === probe.id || b.id === probe.id)
      .map(([a, b]) => (a.id === probe.id ? b.id : a.id)),
  );
  return existing.filter((g) => ids.has(g.id));
}

function overlapWarning(overlaps: AgeGroup[]): HttpError {
  return new HttpError(
    409,
    'age_group_overlap',
    'The age group overlaps another age group with the same gender filter. Repeat the request with confirmOverlap to save it anyway.',
    {},
    undefined,
    { overlaps },
  );
}

export function registerEventRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('event.manage');
  const eventResponse = { type: 'object', properties: { event: eventSchema } } as const;

  app.get(
    '/api/events',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['events'],
        summary:
          'List the events the caller may see: all for administrators, owned events for organizers, granted events for timekeepers',
        response: {
          200: { type: 'object', properties: { events: { type: 'array', items: eventSchema } } },
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      const visible = (await repos.events.list()).filter(
        (e) => auth !== null && canViewEvent(auth, e),
      );
      return { events: await Promise.all(visible.map((e) => toEventView(repos, e))) };
    },
  );

  app.post<{ Body: EventBody }>(
    '/api/events',
    {
      preHandler: requireAction('event.create'),
      schema: {
        tags: ['events'],
        summary: 'Create an event (the time resolution defaults to milliseconds)',
        body: createBodySchema,
        response: { 201: eventResponse },
      },
    },
    async (request, reply) => {
      const templateId = request.body.templateId;
      const template =
        templateId === undefined ? undefined : await repos.eventTemplates.findById(templateId);
      const isAdmin = request.auth?.user.roles.includes('administrator') === true;
      if (
        templateId !== undefined &&
        (template === undefined || (!isAdmin && template.ownerId !== request.auth?.user.id))
      ) {
        throw notFound('Event template not found.');
      }
      const b = applyEventDefaults(request.body);
      const preset = template?.settings;
      const abbreviateNames = b.abbreviateNames ?? preset?.abbreviateNames;
      const event: Event = {
        id: randomUUID(),
        ownerId: request.auth?.user.id ?? '',
        name: b.name.trim(),
        date: b.date,
        location: b.location.trim(),
        registrationDeadline: b.registrationDeadline,
        ...(b.participantLimit !== undefined ? { participantLimit: b.participantLimit } : {}),
        registrationOpen: b.registrationOpen ?? false,
        type: b.type ?? preset?.type ?? 'individual_time_trial',
        ...(b.startInterval !== undefined ? { startInterval: b.startInterval } : {}),
        ageBasis: b.ageBasis ?? 'event_date',
        timeResolution: b.timeResolution,
        ...(b.maxRecordsPerNumber !== undefined
          ? { maxRecordsPerNumber: b.maxRecordsPerNumber }
          : {}),
        syncThresholdMs: b.syncThresholdMs ?? DEFAULT_SYNC_THRESHOLD_MS,
        ...(b.transponderIntervalMs !== undefined
          ? { transponderIntervalMs: b.transponderIntervalMs }
          : {}),
        ...(b.transponderCodeLength !== undefined
          ? { transponderCodeLength: b.transponderCodeLength }
          : {}),
        certificatesEnabled: b.certificatesEnabled ?? preset?.certificatesEnabled ?? true,
        ...(abbreviateNames !== undefined ? { abbreviateNames } : {}),
        resultsPublished: false,
        emailConfirmationEnabled: b.emailConfirmationEnabled ?? false,
        privacyNotice: b.privacyNotice ?? DEFAULT_PRIVACY_NOTICE,
      };
      await ctx.store.transaction(async (r) => {
        await r.events.insert(event);
        if (template !== undefined) {
          for (const group of template.ageGroups) {
            await r.ageGroups.insert({ id: randomUUID(), eventId: event.id, ...group });
          }
        }
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'event.create',
            userId: request.auth?.user.id,
            details: {
              name: event.name,
              ...(template !== undefined ? { templateId: template.id } : {}),
            },
          },
          r,
        );
      });
      return reply.code(201).send({ event: await toEventView(repos, event) });
    },
  );

  app.post<{ Params: { eventId: string }; Body: { name?: string } }>(
    '/api/events/:eventId/clone',
    {
      preHandler: manage,
      schema: {
        tags: ['events'],
        summary:
          'Copy an event with its settings and age groups (no registrations, times or results)',
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { name: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' } },
        },
        response: {
          201: eventResponse,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const source = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      // The access password is not copied: the copy is a fresh, unprotected event.
      const { accessPasswordHash: _password, ...rest } = source;
      void _password;
      const event: Event = {
        ...rest,
        id: randomUUID(),
        ownerId: request.auth?.user.id ?? source.ownerId,
        name: request.body?.name?.trim() ?? source.name,
        // A copy starts closed and unpublished; the organizer reviews it first.
        registrationOpen: false,
        resultsPublished: false,
      };
      await ctx.store.transaction(async (r) => {
        await r.events.insert(event);
        for (const group of await r.ageGroups.listByEvent(source.id)) {
          await r.ageGroups.insert({ ...group, id: randomUUID(), eventId: event.id });
        }
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'event.clone',
            userId: request.auth?.user.id,
            details: { sourceEventId: source.id },
          },
          r,
        );
      });
      return reply.code(201).send({ event: await toEventView(repos, event) });
    },
  );

  const templateSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      ownerId: { type: 'string' },
      name: { type: 'string' },
      settings: { type: 'object', additionalProperties: true },
      ageGroups: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            genderFilter: { type: 'string', enum: [...GENDER_FILTERS] },
            minValue: { type: 'integer' },
            maxValue: { type: 'integer' },
          },
        },
      },
      createdAt: { type: 'integer' },
    },
  } as const;

  app.get(
    '/api/event-templates',
    {
      preHandler: requireAction('event.create'),
      schema: {
        tags: ['event templates'],
        summary: 'Saved event templates of the caller',
        response: {
          200: {
            type: 'object',
            properties: { templates: { type: 'array', items: templateSchema } },
          },
        },
      },
    },
    async (request) => ({
      templates: await repos.eventTemplates.listByOwner(request.auth?.user.id ?? ''),
    }),
  );

  app.post<{ Body: { eventId: string; name: string } }>(
    '/api/event-templates',
    {
      preHandler: requireAction('event.create'),
      schema: {
        tags: ['event templates'],
        summary:
          'Save the settings and age groups of an event as a template (the event must be manageable)',
        body: {
          type: 'object',
          required: ['eventId', 'name'],
          additionalProperties: false,
          properties: {
            eventId: { type: 'string', minLength: 1 },
            name: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
          },
        },
        response: {
          201: { type: 'object', properties: { template: templateSchema } },
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.body.eventId);
      const groups = await repos.ageGroups.listByEvent(event.id);
      const template: EventTemplate = {
        id: randomUUID(),
        ownerId: request.auth?.user.id ?? event.ownerId,
        name: request.body.name.trim(),
        settings: settingsFromEvent(event),
        ageGroups: groups.map(({ name, genderFilter, minValue, maxValue }) => ({
          name,
          genderFilter,
          minValue,
          maxValue,
        })),
        createdAt: ctx.now(),
      };
      await repos.eventTemplates.insert(template);
      await audit(ctx, {
        entity: 'event_template',
        entityId: template.id,
        action: 'event_template.create',
        userId: request.auth?.user.id,
        details: { name: template.name, eventId: event.id, ageGroups: template.ageGroups.length },
      });
      return reply.code(201).send({ template });
    },
  );

  app.delete<{ Params: { templateId: string } }>(
    '/api/event-templates/:templateId',
    {
      preHandler: requireAction('event.create'),
      schema: {
        tags: ['event templates'],
        summary: 'Delete a saved event template (owner or administrator)',
        params: {
          type: 'object',
          required: ['templateId'],
          properties: { templateId: { type: 'string' } },
        },
        response: { 204: { type: 'null' }, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const template = await repos.eventTemplates.findById(request.params.templateId);
      const isAdmin = request.auth?.user.roles.includes('administrator') === true;
      if (template === undefined || (!isAdmin && template.ownerId !== request.auth?.user.id)) {
        throw notFound('Event template not found.');
      }
      if (!(await repos.eventTemplates.delete(template.id))) {
        throw notFound('Event template not found.');
      }
      await audit(ctx, {
        entity: 'event_template',
        entityId: template.id,
        action: 'event_template.delete',
        userId: request.auth?.user.id,
        details: { name: template.name },
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['events'],
        summary:
          'Get an event with its registration count and the number of unassigned registrations',
        params: eventParams,
        response: { 200: eventResponse, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);
      return { event: await toEventView(repos, event) };
    },
  );

  app.patch<{ Params: { eventId: string }; Body: EventPatchBody }>(
    '/api/events/:eventId',
    {
      preHandler: manage,
      schema: {
        tags: ['events'],
        summary:
          'Edit an event. Changing the age basis reassigns registrations; null clears an optional setting.',
        params: eventParams,
        body: patchBodySchema,
        response: { 200: eventResponse, 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const body = request.body;
      const patch: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(body)) {
        if (value === undefined) continue;
        patch[key] =
          typeof value === 'string' && key !== 'privacyNotice' && key !== 'certificateTemplate'
            ? value.trim()
            : value;
      }
      await eventTransaction(ctx.store, event.id, async (r) => {
        await r.events.update(event.id, patch as Parameters<typeof r.events.update>[1]);
        if (body.ageBasis !== undefined && body.ageBasis !== event.ageBasis) {
          const updated = await r.events.findById(event.id);
          if (updated !== undefined) await reassignAgeGroups(r, updated);
        }
        // Resolution and age basis (through the age groups) change the ranking (Req 19.7).
        if (
          (body.timeResolution !== undefined && body.timeResolution !== event.timeResolution) ||
          (body.ageBasis !== undefined && body.ageBasis !== event.ageBasis) ||
          body.startInterval !== undefined
        ) {
          await recalculateEventResults(r, event.id);
        }
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'event.update',
            userId: request.auth?.user.id,
            details: { fields: Object.keys(patch) },
          },
          r,
        );
      });
      const updated = await repos.events.findById(event.id);
      return { event: await toEventView(repos, updated ?? event) };
    },
  );

  const setRegistration =
    (open: boolean) => async (request: FastifyRequest<{ Params: { eventId: string } }>) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      await repos.events.update(event.id, { registrationOpen: open });
      await audit(ctx, {
        entity: 'event',
        entityId: event.id,
        action: open ? 'event.registration.open' : 'event.registration.close',
        userId: request.auth?.user.id,
      });
      const updated = await repos.events.findById(event.id);
      return { event: await toEventView(repos, updated ?? event) };
    };
  for (const open of [true, false]) {
    app.post<{ Params: { eventId: string } }>(
      `/api/events/:eventId/registration/${open ? 'open' : 'close'}`,
      {
        preHandler: manage,
        schema: {
          tags: ['events'],
          summary: `${open ? 'Open' : 'Close'} registration; the public form reflects it immediately`,
          params: eventParams,
          response: { 200: eventResponse, 403: errorResponseSchema, 404: errorResponseSchema },
        },
      },
      setRegistration(open),
    );
  }

  app.delete<{ Params: { eventId: string }; Querystring: { confirm?: boolean } }>(
    '/api/events/:eventId',
    {
      preHandler: manage,
      schema: {
        tags: ['events'],
        summary:
          'Delete an event with all its data. Events with registrations need confirm=true; without it the response (409) lists what would be deleted.',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { confirm: { type: 'boolean' } },
        },
        response: {
          204: { type: 'null' },
          404: errorResponseSchema,
          409: {
            type: 'object',
            properties: {
              error: { type: 'string' },
              message: { type: 'string' },
              registrationCount: { type: 'integer' },
              timeRecordCount: { type: 'integer' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const registrationCount = await repos.registrations.countByEvent(event.id);
      if (registrationCount > 0 && request.query.confirm !== true) {
        const timeRecordCount = (
          await repos.timeRecords.listByEvent(event.id, { includeDeleted: true })
        ).length;
        throw new HttpError(
          409,
          'confirmation_required',
          'The event contains registrations. Repeat the request with confirm=true to delete the event and all its data.',
          {},
          undefined,
          { registrationCount, timeRecordCount },
        );
      }
      await ctx.store.transaction(async (r) => {
        await r.events.delete(event.id);
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'event.delete',
            userId: request.auth?.user.id,
            details: { name: event.name, registrationCount },
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );

  // --- age groups ------------------------------------------------------------------------

  app.get(
    '/api/age-group-templates',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['age groups'],
        summary: 'Age group templates that can be applied to an event',
        response: {
          200: {
            type: 'object',
            properties: {
              templates: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    ageGroups: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: { type: 'string' },
                          genderFilter: { type: 'string' },
                          minValue: { type: 'integer' },
                          maxValue: { type: 'integer' },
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
    () => ({ templates: AGE_GROUP_TEMPLATES }),
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/age-groups',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['age groups'],
        summary: 'List the age groups of an event',
        params: eventParams,
        response: {
          200: {
            type: 'object',
            properties: { ageGroups: { type: 'array', items: ageGroupSchema } },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      await loadViewableEvent(ctx, request.auth, request.params.eventId);
      return { ageGroups: await repos.ageGroups.listByEvent(request.params.eventId) };
    },
  );

  const ageGroupResponse = {
    type: 'object',
    properties: { ageGroup: ageGroupSchema, reassigned: { type: 'integer' } },
  } as const;

  app.post<{ Params: { eventId: string }; Body: AgeGroupBody }>(
    '/api/events/:eventId/age-groups',
    {
      preHandler: manage,
      schema: {
        tags: ['age groups'],
        summary:
          'Create an age group. An overlap with a group of the same gender filter needs confirmOverlap (409 otherwise). Registrations are reassigned.',
        params: eventParams,
        body: {
          type: 'object',
          required: ['name', 'genderFilter', 'minValue', 'maxValue'],
          additionalProperties: false,
          properties: ageGroupFields,
        },
        response: { 201: ageGroupResponse, 409: overlapConflictSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const { confirmOverlap, ...input } = request.body;
      if (!validateAgeGroupRange(input.minValue, input.maxValue)) throw rangeError();
      const overlaps = await overlapsWith(repos, event.id, input);
      if (overlaps.length > 0 && confirmOverlap !== true) throw overlapWarning(overlaps);
      const ageGroup: AgeGroup = {
        id: randomUUID(),
        eventId: event.id,
        ...input,
        name: input.name.trim(),
      };
      const reassigned = await eventTransaction(ctx.store, event.id, async (r) => {
        await r.ageGroups.insert(ageGroup);
        const count = await reassignAgeGroups(r, event);
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'age_group',
            entityId: ageGroup.id,
            action: 'age_group.create',
            userId: request.auth?.user.id,
            details: { eventId: event.id, name: ageGroup.name },
          },
          r,
        );
        return count;
      });
      return reply.code(201).send({ ageGroup, reassigned });
    },
  );

  app.post<{ Params: { eventId: string }; Body: { templateId: string } }>(
    '/api/events/:eventId/age-groups/from-template',
    {
      preHandler: manage,
      schema: {
        tags: ['age groups'],
        summary: 'Create the age groups of a template for the event; they can be edited afterwards',
        params: eventParams,
        body: {
          type: 'object',
          required: ['templateId'],
          additionalProperties: false,
          properties: { templateId: { type: 'string' } },
        },
        response: {
          201: {
            type: 'object',
            properties: {
              ageGroups: { type: 'array', items: ageGroupSchema },
              overlaps: { type: 'array', items: ageGroupSchema },
              reassigned: { type: 'integer' },
            },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const template = findTemplate(request.body.templateId);
      if (template === undefined) throw notFound('Age group template not found.');
      const existing = await repos.ageGroups.listByEvent(event.id);
      const created: AgeGroup[] = template.ageGroups.map((g) => ({
        id: randomUUID(),
        eventId: event.id,
        ...g,
      }));
      // Template groups overlapping groups that already exist are created but reported.
      const overlapping = new Map<string, AgeGroup>();
      for (const [a, b] of findAgeGroupOverlaps([...existing, ...created])) {
        for (const g of [a, b]) {
          const found = [...existing, ...created].find((x) => x.id === g.id);
          if (found !== undefined) overlapping.set(found.id, found);
        }
      }
      const reassigned = await eventTransaction(ctx.store, event.id, async (r) => {
        for (const g of created) await r.ageGroups.insert(g);
        const count = await reassignAgeGroups(r, event);
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'age_group.template',
            userId: request.auth?.user.id,
            details: { templateId: template.id, created: created.length },
          },
          r,
        );
        return count;
      });
      return reply
        .code(201)
        .send({ ageGroups: created, overlaps: [...overlapping.values()], reassigned });
    },
  );

  const groupParams = {
    type: 'object',
    properties: { eventId: { type: 'string' }, ageGroupId: { type: 'string' } },
  } as const;

  async function loadGroup(eventId: string, ageGroupId: string): Promise<AgeGroup> {
    const group = await repos.ageGroups.findById(ageGroupId);
    if (group === undefined || group.eventId !== eventId) throw notFound('Age group not found.');
    return group;
  }

  app.patch<{
    Params: { eventId: string; ageGroupId: string };
    Body: Partial<AgeGroupBody>;
  }>(
    '/api/events/:eventId/age-groups/:ageGroupId',
    {
      preHandler: manage,
      schema: {
        tags: ['age groups'],
        summary: 'Edit an age group; registrations are reassigned',
        params: groupParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: ageGroupFields,
        },
        response: { 200: ageGroupResponse, 409: overlapConflictSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const group = await loadGroup(event.id, request.params.ageGroupId);
      const { confirmOverlap, ...changes } = request.body;
      const next: AgeGroup = {
        ...group,
        ...(changes.name !== undefined ? { name: changes.name.trim() } : {}),
        ...(changes.genderFilter !== undefined ? { genderFilter: changes.genderFilter } : {}),
        ...(changes.minValue !== undefined ? { minValue: changes.minValue } : {}),
        ...(changes.maxValue !== undefined ? { maxValue: changes.maxValue } : {}),
      };
      if (!validateAgeGroupRange(next.minValue, next.maxValue)) throw rangeError();
      const overlaps = await overlapsWith(repos, event.id, next, group.id);
      if (overlaps.length > 0 && confirmOverlap !== true) throw overlapWarning(overlaps);
      const reassigned = await eventTransaction(ctx.store, event.id, async (r) => {
        await r.ageGroups.update(group.id, {
          name: next.name,
          genderFilter: next.genderFilter,
          minValue: next.minValue,
          maxValue: next.maxValue,
        });
        const count = await reassignAgeGroups(r, event);
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'age_group',
            entityId: group.id,
            action: 'age_group.update',
            userId: request.auth?.user.id,
            previousValue: group,
          },
          r,
        );
        return count;
      });
      return { ageGroup: next, reassigned };
    },
  );

  app.delete<{ Params: { eventId: string; ageGroupId: string } }>(
    '/api/events/:eventId/age-groups/:ageGroupId',
    {
      preHandler: manage,
      schema: {
        tags: ['age groups'],
        summary: 'Delete an age group; its registrations are reassigned',
        params: groupParams,
        response: {
          200: { type: 'object', properties: { reassigned: { type: 'integer' } } },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const group = await loadGroup(event.id, request.params.ageGroupId);
      const reassigned = await eventTransaction(ctx.store, event.id, async (r) => {
        await r.ageGroups.delete(group.id);
        // The foreign key clears `ageGroupId`; the pass below finds the next matching group.
        const count = await reassignAgeGroups(r, event);
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'age_group',
            entityId: group.id,
            action: 'age_group.delete',
            userId: request.auth?.user.id,
            previousValue: group,
          },
          r,
        );
        return count;
      });
      return { reassigned };
    },
  );
}
