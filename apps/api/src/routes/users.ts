/** User management, per-event timekeeper grants, and the audit log (Req 10.1, 10.7, 10.8, 12.7). */
import { randomBytes, randomUUID } from 'node:crypto';
import { ROLES, type Role } from '@open-timing/shared';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import { hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../auth/passwords.js';
import { toPublicUser, type AppContext } from '../context.js';
import type { Repositories, UserRow } from '../db/repositories.js';
import { badRequest, conflict, errorResponseSchema, notFound } from '../http/errors.js';
import { normalizeEmail, publicUserSchema, sendResetEmail } from './auth.js';

const rolesSchema = {
  type: 'array',
  minItems: 1,
  uniqueItems: true,
  items: { type: 'string', enum: [...ROLES] },
} as const;
const passwordSchema = {
  type: 'string',
  minLength: PASSWORD_MIN_LENGTH,
  maxLength: PASSWORD_MAX_LENGTH,
} as const;

function isActiveAdmin(user: UserRow): boolean {
  return user.active && user.roles.includes('administrator');
}

/** The last active administrator may not be deactivated or demoted: nobody could manage users. */
async function assertAdminRemains(
  repos: Repositories,
  target: UserRow,
  next: UserRow,
): Promise<void> {
  if (!isActiveAdmin(target) || isActiveAdmin(next)) return;
  const others = (await repos.users.list()).filter((u) => u.id !== target.id && isActiveAdmin(u));
  if (others.length === 0) {
    throw conflict('last_administrator', 'At least one active administrator must remain.');
  }
}

export function registerUserRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('user.manage');
  const userList = { type: 'array', items: publicUserSchema } as const;

  app.get(
    '/api/users',
    {
      preHandler: manage,
      schema: {
        tags: ['users'],
        summary: 'List users (administrator)',
        response: { 200: { type: 'object', properties: { users: userList } } },
      },
    },
    async () => ({ users: (await repos.users.list()).map(toPublicUser) }),
  );

  app.post<{ Body: { email: string; displayName: string; roles: Role[]; password?: string } }>(
    '/api/users',
    {
      preHandler: manage,
      schema: {
        tags: ['users'],
        summary:
          'Create a user (administrator). Without a password, an invitation email with a reset link is sent.',
        body: {
          type: 'object',
          required: ['email', 'displayName', 'roles'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', format: 'email', maxLength: 254 },
            displayName: { type: 'string', minLength: 1, maxLength: 100 },
            roles: rolesSchema,
            password: passwordSchema,
          },
        },
        response: {
          201: { type: 'object', properties: { user: publicUserSchema } },
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      if ((await repos.users.findByEmail(email)) !== undefined) {
        throw conflict('email_taken', 'A user with this email address already exists.');
      }
      const invite = request.body.password === undefined;
      // An invited user gets an unguessable placeholder password until the link is used.
      const passwordHash = await hashPassword(
        request.body.password ?? randomBytes(32).toString('hex'),
      );
      const user: UserRow = {
        id: randomUUID(),
        email,
        displayName: request.body.displayName.trim(),
        passwordHash,
        roles: request.body.roles,
        active: true,
        failedLoginCount: 0,
        createdAt: ctx.now(),
      };
      await ctx.store.transaction(async (r) => {
        await r.users.insert(user);
        await audit(
          ctx,
          {
            entity: 'user',
            entityId: user.id,
            action: 'user.create',
            userId: request.auth?.user.id,
            details: { email, roles: user.roles },
          },
          r,
        );
      });
      if (invite) await sendResetEmail(ctx, user, 'invitation');
      return reply.code(201).send({ user: toPublicUser(user) });
    },
  );

  app.patch<{
    Params: { id: string };
    Body: { displayName?: string; roles?: Role[]; active?: boolean; password?: string };
  }>(
    '/api/users/:id',
    {
      preHandler: manage,
      schema: {
        tags: ['users'],
        summary: 'Update a user (administrator). Deactivating ends all sessions of the user.',
        params: { type: 'object', properties: { id: { type: 'string' } } },
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            displayName: { type: 'string', minLength: 1, maxLength: 100 },
            roles: rolesSchema,
            active: { type: 'boolean' },
            password: passwordSchema,
          },
        },
        response: {
          200: { type: 'object', properties: { user: publicUserSchema } },
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const target = await repos.users.findById(request.params.id);
      if (target === undefined) throw notFound('User not found.');
      const { displayName, roles, active, password } = request.body;
      const next: UserRow = {
        ...target,
        ...(displayName !== undefined ? { displayName: displayName.trim() } : {}),
        ...(roles !== undefined ? { roles } : {}),
        ...(active !== undefined ? { active } : {}),
      };
      const passwordHash = password !== undefined ? await hashPassword(password) : undefined;
      const actor = request.auth?.user.id;
      await ctx.store.transaction(async (r) => {
        await assertAdminRemains(r, target, next);
        await r.users.update(target.id, {
          displayName: next.displayName,
          roles: next.roles,
          active: next.active,
          ...(passwordHash !== undefined ? { passwordHash } : {}),
          // Reactivating or setting a password clears an old lockout.
          ...(active === true || passwordHash !== undefined
            ? { failedLoginCount: 0, lockedUntil: null }
            : {}),
        });
        if (target.active && !next.active) await r.sessions.deleteByUser(target.id);
        if (passwordHash !== undefined) await r.sessions.deleteByUser(target.id);
        const action = target.active && !next.active ? 'user.deactivate' : 'user.update';
        await audit(
          ctx,
          {
            entity: 'user',
            entityId: target.id,
            action,
            userId: actor,
            previousValue: {
              displayName: target.displayName,
              roles: target.roles,
              active: target.active,
            },
            details: { passwordChanged: passwordHash !== undefined },
          },
          r,
        );
      });
      const updated = await repos.users.findById(target.id);
      return { user: toPublicUser(updated ?? next) };
    },
  );

  const eventGrantParams = {
    type: 'object',
    properties: { eventId: { type: 'string' }, userId: { type: 'string' } },
  } as const;

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/grants',
    {
      preHandler: requireAction('event.manage', 'eventId'),
      schema: {
        tags: ['users'],
        summary: 'List timekeepers with access to an event',
        params: { type: 'object', properties: { eventId: { type: 'string' } } },
        response: {
          200: {
            type: 'object',
            properties: {
              grants: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    userId: { type: 'string' },
                    eventId: { type: 'string' },
                    grantedAt: { type: 'integer' },
                  },
                },
              },
            },
          },
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      await loadManagedEvent(ctx, request.auth, request.params.eventId);
      return { grants: await repos.eventGrants.listForEvent(request.params.eventId) };
    },
  );

  app.put<{ Params: { eventId: string; userId: string } }>(
    '/api/events/:eventId/grants/:userId',
    {
      preHandler: requireAction('event.manage', 'eventId'),
      schema: {
        tags: ['users'],
        summary: 'Grant a timekeeper access to an event (idempotent)',
        params: eventGrantParams,
        response: { 204: { type: 'null' }, 400: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { eventId, userId } = request.params;
      await loadManagedEvent(ctx, request.auth, eventId);
      const target = await repos.users.findById(userId);
      if (target === undefined) throw notFound('User not found.');
      if (!target.roles.includes('timekeeper')) {
        throw badRequest(
          'not_a_timekeeper',
          'Only users with the timekeeper role can be granted event access.',
        );
      }
      await repos.eventGrants.grant(userId, eventId, ctx.now());
      await audit(ctx, {
        entity: 'event',
        entityId: eventId,
        action: 'grant.add',
        userId: request.auth?.user.id,
        details: { grantedUserId: userId },
      });
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { eventId: string; userId: string } }>(
    '/api/events/:eventId/grants/:userId',
    {
      preHandler: requireAction('event.manage', 'eventId'),
      schema: {
        tags: ['users'],
        summary: 'Revoke a timekeeper’s access to an event',
        params: eventGrantParams,
        response: { 204: { type: 'null' }, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { eventId, userId } = request.params;
      await loadManagedEvent(ctx, request.auth, eventId);
      if (!(await repos.eventGrants.revoke(userId, eventId))) throw notFound('Grant not found.');
      await audit(ctx, {
        entity: 'event',
        entityId: eventId,
        action: 'grant.remove',
        userId: request.auth?.user.id,
        details: { revokedUserId: userId },
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { limit?: number; offset?: number } }>(
    '/api/audit-log',
    {
      preHandler: manage,
      schema: {
        tags: ['audit'],
        summary: 'Audit log, newest first (administrator)',
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
            offset: { type: 'integer', minimum: 0, default: 0 },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              entries: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: true,
                  properties: {
                    id: { type: 'string' },
                    entity: { type: 'string' },
                    entityId: { type: 'string' },
                    action: { type: 'string' },
                    userId: { type: 'string' },
                    changedAt: { type: 'integer' },
                    previousValue: {},
                    details: {},
                  },
                },
              },
            },
          },
        },
      },
    },
    async (request) => ({
      entries: await repos.audit.list({
        limit: request.query.limit ?? 100,
        offset: request.query.offset ?? 0,
      }),
    }),
  );
}
