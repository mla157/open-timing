/**
 * Public self-registration and organizer registration management
 * (Req 1.1-1.10, 4.1-4.3, 12.3, 12.6, 17.9, 17.10).
 */
import { assignAgeGroup } from '@open-timing/domain';
import {
  GENDERS,
  PARTICIPATION_STATUSES,
  type Event,
  type Gender,
  type ParticipationStatus,
} from '@open-timing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import { createRepositories, type RegistrationRow } from '../db/repositories.js';
import {
  buildRegistration,
  findRegistrationConflict,
  lockEvent,
  toConflictError,
} from '../events/registration-service.js';
import { eventTransaction, recalculateEventResults } from '../events/results-service.js';
import { registrationState, type RegistrationClosedReason } from '../events/service.js';
import { HttpError, errorResponseSchema, notFound } from '../http/errors.js';
import {
  eventParams,
  organizerRegistrationBodySchema,
  registrationFormSchema,
  registrationSchema,
} from './schemas.js';
import { toRecordView } from './time-records.js';

/**
 * Self-registration submissions allowed per client address and 10 minutes. More are answered
 * with 429 for 10 minutes. In-process, like the login limiter (a single instance per database).
 */
export const REGISTRATION_RATE_LIMIT = 20;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface RegistrationFormBody {
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: Gender;
  contact: string;
  consent: true;
  transponderCode?: string;
}

/** The organizer editor also takes a start number and start time (late entry, roadmap 2.5). */
interface OrganizerRegistrationFormBody extends RegistrationFormBody {
  startNumber?: number;
  startTime?: number;
}

const publicEventSchema = {
  type: 'object',
  properties: {
    event: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        date: { type: 'string' },
        location: { type: 'string' },
        registrationDeadline: { type: 'integer' },
        privacyNotice: { type: 'string' },
        registration: {
          type: 'object',
          properties: {
            open: { type: 'boolean' },
            reason: { type: 'string', enum: ['closed', 'deadline_passed', 'limit_reached'] },
          },
        },
      },
    },
  },
} as const;

const closedSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
    reason: { type: 'string' },
  },
} as const;

function closedError(reason: RegistrationClosedReason): HttpError {
  return new HttpError(
    409,
    'registration_closed',
    'Registration for this event is closed.',
    {},
    undefined,
    { reason },
  );
}

type ListQuery = {
  q?: string;
  assignmentStatus?: 'assigned' | 'unassigned';
  sortBy?: SortKey;
  order?: 'asc' | 'desc';
};
const SORT_KEYS = [
  'createdAt',
  'lastName',
  'firstName',
  'birthDate',
  'gender',
  'startNumber',
  'assignmentStatus',
] as const;
type SortKey = (typeof SORT_KEYS)[number];

function compareBy(key: SortKey, order: 'asc' | 'desc') {
  const sign = order === 'asc' ? 1 : -1;
  return (a: RegistrationRow, b: RegistrationRow): number => {
    const x = a[key];
    const y = b[key];
    // Missing values (no start number yet) sort last in both directions.
    if (x === undefined && y === undefined) return a.id.localeCompare(b.id);
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    const c =
      typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return c !== 0 ? sign * c : a.id.localeCompare(b.id);
  };
}

export function registerRegistrationRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('registration.manage');

  // --- public ----------------------------------------------------------------------------

  app.get<{ Params: { eventId: string } }>(
    '/api/public/events/:eventId',
    {
      schema: {
        tags: ['public'],
        summary:
          'Public event data for the self-registration form, including whether registration is open',
        security: [],
        params: eventParams,
        response: { 200: publicEventSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      const state = registrationState(
        event,
        await repos.registrations.countByEvent(event.id),
        ctx.now(),
      );
      return {
        event: {
          id: event.id,
          name: event.name,
          date: event.date,
          location: event.location,
          registrationDeadline: event.registrationDeadline,
          privacyNotice: event.privacyNotice,
          registration: state,
        },
      };
    },
  );

  /** Counts every submission, valid or not, so invalid requests cannot be used to probe. */
  const limitSubmissions = async (request: FastifyRequest): Promise<void> => {
    const key = `registration:${request.ip}`;
    const status = await ctx.registrationLimiter.check(key);
    const after = status.blocked ? status : await ctx.registrationLimiter.recordFailure(key);
    if (after.blocked) {
      const seconds = Math.max(
        1,
        Math.ceil(((after.blockedUntil ?? ctx.now()) - ctx.now()) / 1000),
      );
      return Promise.reject(
        new HttpError(
          429,
          'too_many_requests',
          'Too many registration attempts. Try again later.',
          { 'Retry-After': String(seconds) },
        ),
      );
    }
    return Promise.resolve();
  };

  app.post<{ Params: { eventId: string }; Body: RegistrationFormBody }>(
    '/api/public/events/:eventId/registrations',
    {
      preValidation: limitSubmissions,
      schema: {
        tags: ['public'],
        summary:
          'Self-registration without login. Needs consent; rejected after the deadline, at the participant limit or as a duplicate. Rate limited per client address.',
        security: [],
        params: eventParams,
        body: registrationFormSchema,
        response: {
          201: {
            type: 'object',
            properties: {
              registrationId: { type: 'string' },
              assignmentStatus: { type: 'string', enum: ['assigned', 'unassigned'] },
              ageGroupName: { type: 'string' },
            },
          },
          404: errorResponseSchema,
          409: closedSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      const now = ctx.now();
      const { registration, ageGroupName } = await ctx.store.db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const r = createRepositories(tx);
        const existing = await r.registrations.listByEvent(event.id);
        const state = registrationState(event, existing.length, now);
        if (!state.open) throw closedError(state.reason);
        const { consent: _consent, ...data } = request.body;
        void _consent;
        // The form schema has no transponder code: organizers assign it (Req 17.9).
        const conflict = findRegistrationConflict(existing, data);
        if (conflict !== undefined) throw toConflictError(conflict);
        const groups = await r.ageGroups.listByEvent(event.id);
        const row = buildRegistration(event, groups, { ...data, consentAt: now }, now);
        await r.registrations.insert(row);
        await recalculateEventResults(r, event.id);
        return {
          registration: row,
          ageGroupName: groups.find((g) => g.id === row.ageGroupId)?.name,
        };
      });
      if (registration.assignmentStatus === 'unassigned') {
        // The organizer sees the count in the event (`unassignedCount`); the log helps operators.
        ctx.log.info(
          { eventId: event.id, registrationId: registration.id },
          'Registration has no matching age group',
        );
      }
      await sendConfirmation(ctx, event, registration);
      return reply.code(201).send({
        registrationId: registration.id,
        assignmentStatus: registration.assignmentStatus,
        ...(ageGroupName !== undefined ? { ageGroupName } : {}),
      });
    },
  );

  // --- organizer -------------------------------------------------------------------------

  const registrationParams = {
    type: 'object',
    properties: { eventId: { type: 'string' }, registrationId: { type: 'string' } },
  } as const;
  const registrationResponse = {
    type: 'object',
    properties: { registration: registrationSchema },
  } as const;

  app.get<{ Params: { eventId: string }; Querystring: ListQuery }>(
    '/api/events/:eventId/registrations',
    {
      preHandler: manage,
      schema: {
        tags: ['registrations'],
        summary: 'List registrations with search, filter and sort (Req 4.1)',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            q: { type: 'string', maxLength: 200 },
            assignmentStatus: { type: 'string', enum: ['assigned', 'unassigned'] },
            sortBy: { type: 'string', enum: [...SORT_KEYS] },
            order: { type: 'string', enum: ['asc', 'desc'] },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              registrations: { type: 'array', items: registrationSchema },
              total: { type: 'integer' },
            },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const { q, assignmentStatus, sortBy = 'createdAt', order = 'asc' } = request.query;
      const needle = q?.trim().toLowerCase();
      const rows = (await repos.registrations.listByEvent(event.id))
        .filter((r) => assignmentStatus === undefined || r.assignmentStatus === assignmentStatus)
        .filter(
          (r) =>
            needle === undefined ||
            needle === '' ||
            [r.firstName, r.lastName, r.contact, r.transponderCode, r.startNumber?.toString()].some(
              (v) => v?.toLowerCase().includes(needle) === true,
            ),
        )
        .sort(compareBy(sortBy, order));
      return { registrations: rows, total: rows.length };
    },
  );

  async function loadRegistration(eventId: string, id: string): Promise<RegistrationRow> {
    const row = await repos.registrations.findById(id);
    if (row === undefined || row.eventId !== eventId) throw notFound('Registration not found.');
    return row;
  }

  app.get<{ Params: { eventId: string; registrationId: string } }>(
    '/api/events/:eventId/registrations/:registrationId',
    {
      preHandler: manage,
      schema: {
        tags: ['registrations'],
        summary: 'Get a registration',
        params: registrationParams,
        response: { 200: registrationResponse, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      return { registration: await loadRegistration(event.id, request.params.registrationId) };
    },
  );

  app.post<{ Params: { eventId: string }; Body: OrganizerRegistrationFormBody }>(
    '/api/events/:eventId/registrations',
    {
      preHandler: manage,
      schema: {
        tags: ['registrations'],
        summary:
          'Add a registration (organizer). Same validation as the public form; ignores deadline and participant limit. A transponder code, start number and start time may be assigned.',
        params: eventParams,
        body: organizerRegistrationBodySchema,
        response: { 201: registrationResponse, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const now = ctx.now();
      const { consent: _consent, ...data } = request.body;
      void _consent;
      const row = await ctx.store.db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const r = createRepositories(tx);
        const conflict = findRegistrationConflict(
          await r.registrations.listByEvent(event.id),
          data,
        );
        if (conflict !== undefined) throw toConflictError(conflict);
        const built = buildRegistration(
          event,
          await r.ageGroups.listByEvent(event.id),
          { ...data, consentAt: now },
          now,
        );
        await r.registrations.insert(built);
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'registration',
            entityId: built.id,
            action: 'registration.create',
            userId: request.auth?.user.id,
            details: { eventId: event.id },
          },
          r,
        );
        return built;
      });
      return reply.code(201).send({ registration: row });
    },
  );

  interface PatchBody {
    firstName?: string;
    lastName?: string;
    birthDate?: string;
    gender?: Gender;
    contact?: string;
    transponderCode?: string | null;
    participationStatus?: ParticipationStatus;
    startNumber?: number | null;
    startTime?: number | null;
  }
  const formProps = organizerRegistrationBodySchema.properties;

  app.patch<{ Params: { eventId: string; registrationId: string }; Body: PatchBody }>(
    '/api/events/:eventId/registrations/:registrationId',
    {
      preHandler: manage,
      schema: {
        tags: ['registrations'],
        summary:
          'Edit a registration. Same validation as the public form. The age group is re-evaluated; null clears the transponder code, start number or start time.',
        params: registrationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            firstName: formProps.firstName,
            lastName: formProps.lastName,
            birthDate: formProps.birthDate,
            gender: { type: 'string', enum: [...GENDERS] },
            contact: formProps.contact,
            transponderCode: { ...formProps.transponderCode, type: ['string', 'null'] },
            participationStatus: { type: 'string', enum: [...PARTICIPATION_STATUSES] },
            startNumber: { type: ['integer', 'null'], minimum: 1 },
            startTime: { type: ['integer', 'null'] },
          },
        },
        response: { 200: registrationResponse, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const current = await loadRegistration(event.id, request.params.registrationId);
      const b = request.body;
      const next: RegistrationRow = { ...current };
      if (b.firstName !== undefined) next.firstName = b.firstName.trim();
      if (b.lastName !== undefined) next.lastName = b.lastName.trim();
      if (b.birthDate !== undefined) next.birthDate = b.birthDate;
      if (b.gender !== undefined) next.gender = b.gender;
      if (b.contact !== undefined) next.contact = b.contact.trim();
      if (b.participationStatus !== undefined) next.participationStatus = b.participationStatus;
      for (const key of ['transponderCode', 'startNumber', 'startTime'] as const) {
        const value = b[key];
        if (value === null) delete next[key];
        else if (value !== undefined) Object.assign(next, { [key]: value });
      }
      await ctx.store.db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const r = createRepositories(tx);
        const others = (await r.registrations.listByEvent(event.id)).filter(
          (o) => o.id !== current.id,
        );
        const conflict = findRegistrationConflict(others, next);
        if (conflict !== undefined) throw toConflictError(conflict);
        const groups = await r.ageGroups.listByEvent(event.id);
        const assignment = assignAgeGroup(next, event, groups);
        await r.registrations.update(current.id, {
          firstName: next.firstName,
          lastName: next.lastName,
          birthDate: next.birthDate,
          gender: next.gender,
          contact: next.contact,
          participationStatus: next.participationStatus,
          transponderCode: next.transponderCode ?? null,
          startNumber: next.startNumber ?? null,
          startTime: next.startTime ?? null,
          ageGroupId: assignment.ageGroupId ?? null,
          assignmentStatus: assignment.assignmentStatus,
        });
        // Status, age group and start time feed the results (Req 5.8, 7.1).
        await recalculateEventResults(r, event.id);
        await audit(
          ctx,
          {
            entity: 'registration',
            entityId: current.id,
            action: 'registration.update',
            userId: request.auth?.user.id,
            details: { eventId: event.id, fields: Object.keys(b) },
          },
          r,
        );
      });
      return { registration: await loadRegistration(event.id, current.id) };
    },
  );

  app.delete<{
    Params: { eventId: string; registrationId: string };
    Querystring: { confirm?: boolean };
  }>(
    '/api/events/:eventId/registrations/:registrationId',
    {
      preHandler: manage,
      schema: {
        tags: ['registrations'],
        summary:
          'Delete a registration and its time records (Req 4.3). Needs confirm=true; without it the response (409) states what would be deleted.',
        params: registrationParams,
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
              timeRecordCount: { type: 'integer' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const row = await loadRegistration(event.id, request.params.registrationId);
      if (request.query.confirm !== true) {
        const timeRecordCount = (
          await repos.timeRecords.listByEvent(event.id, { includeDeleted: true })
        ).filter((t) => t.registrationId === row.id).length;
        throw new HttpError(
          409,
          'confirmation_required',
          'Repeat the request with confirm=true to delete the registration and its time records.',
          {},
          undefined,
          { timeRecordCount },
        );
      }
      const removed = await eventTransaction(ctx.store, event.id, async (r) => {
        const records = (await r.timeRecords.listByEvent(event.id)).filter(
          (t) => t.registrationId === row.id,
        );
        await r.timeRecords.deleteByRegistration(row.id);
        await r.registrations.delete(row.id);
        await recalculateEventResults(r, event.id);
        // No personal data in the audit entry: the registration is gone for good (Req 12.4).
        await audit(
          ctx,
          {
            entity: 'registration',
            entityId: row.id,
            action: 'registration.delete',
            userId: request.auth?.user.id,
            details: { eventId: event.id },
          },
          r,
        );
        return records;
      });
      // Connected timekeeping views drop the removed records and refresh the ranking (Req 5.9, 7.1).
      const numbers = new Map([[row.id, row.startNumber]]);
      for (const record of removed) {
        ctx.bus.publish(event.id, {
          event: 'record.deleted',
          data: toRecordView({ ...record, deleted: true }, numbers),
        });
      }
      ctx.bus.publish(event.id, { event: 'results.updated', data: { eventId: event.id } });
      return reply.code(204).send();
    },
  );
}

/**
 * Optional confirmation email (Req 1.8-1.10). A failure never undoes the registration; it is
 * logged with the registration identifier and the reason.
 */
async function sendConfirmation(
  ctx: AppContext,
  event: Event,
  registration: RegistrationRow,
): Promise<void> {
  if (!event.emailConfirmationEnabled || !EMAIL.test(registration.contact)) return;
  try {
    await ctx.mailer.send({
      to: registration.contact,
      subject: `Registration confirmed: ${event.name}`,
      text: [
        `Hello ${registration.firstName},`,
        '',
        `your registration for ${event.name} on ${event.date} (${event.location}) was received.`,
        `Your registration number is ${registration.id}.`,
      ].join('\n'),
    });
  } catch (err) {
    ctx.log.error(
      {
        registrationId: registration.id,
        reason: err instanceof Error ? err.message : String(err),
      },
      'Confirmation email failed',
    );
  }
}
