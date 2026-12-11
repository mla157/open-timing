/** User management, per-event timekeeper grants, and the audit log (Req 10.1, 10.7, 10.8, 12.7). */
import { randomBytes, randomUUID } from 'node:crypto';
import { parseUserCsv } from '@open-timing/domain';
import { ROLES, type Role } from '@open-timing/shared';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction, requireAuth } from '../auth/guards.js';
import {
  hashPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyPassword,
} from '../auth/passwords.js';
import { SESSION_COOKIE } from '../auth/sessions.js';
import { toPublicUser, type AppContext, type AuthContext } from '../context.js';
import { createRepositories, type Repositories, type UserRow } from '../db/repositories.js';
import {
  badRequest,
  conflict,
  errorResponseSchema,
  forbidden,
  HttpError,
  notFound,
  unauthorized,
} from '../http/errors.js';
import { KeyedSerializer } from '../http/serialize.js';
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
  // Serializes current-password checks per user so parallel guesses cannot race the limiter.
  const passwordChangeAttempts = new KeyedSerializer();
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
      await ctx.store.db.transaction(async (tx) => {
        // On PostgreSQL, two concurrent demotions/deactivations of the last two administrators
        // would otherwise both see the other one as active and both commit, leaving none. The
        // table lock serializes them, like the first-run setup. SQLite already serializes writers.
        if (tx.dialect === 'postgres') {
          await tx.run('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        }
        const r = createRepositories(tx);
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

  // --- own account (any signed-in user) ------------------------------------------------------

  const accountResponse = { type: 'object', properties: { user: publicUserSchema } } as const;
  const sessionListSchema = {
    type: 'object',
    properties: {
      sessions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            createdAt: { type: 'integer' },
            lastSeenAt: { type: 'integer' },
            current: { type: 'boolean' },
          },
        },
      },
    },
  } as const;

  function ownAuth(request: { auth: AuthContext | null }): AuthContext {
    if (request.auth === null) throw unauthorized();
    return request.auth;
  }

  /** On a demo instance the accounts are shared by every visitor: nobody may change the shared
   *  password or end sessions (that would lock out or kick out everyone else). */
  function rejectInDemoMode(message: string): void {
    if (ctx.config.demoMode) throw forbidden(message);
  }

  app.patch<{
    Body: { displayName?: string; currentPassword?: string; newPassword?: string };
  }>(
    '/api/users/me',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['users'],
        summary:
          'Update your own display name or password. A password change ends every other session. On a demo instance, password changes are refused (shared demo accounts).',
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            displayName: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
            currentPassword: { type: 'string', minLength: 1, maxLength: PASSWORD_MAX_LENGTH },
            newPassword: passwordSchema,
          },
        },
        response: { 200: accountResponse, 400: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request) => {
      const auth = ownAuth(request);
      const { displayName, currentPassword, newPassword } = request.body;
      const wantsPassword = currentPassword !== undefined || newPassword !== undefined;
      if (wantsPassword) rejectInDemoMode('Password changes are disabled on a demo instance.');
      if (wantsPassword && (currentPassword === undefined || newPassword === undefined)) {
        throw badRequest(
          'password_change_incomplete',
          'Send both the current password and the new password.',
        );
      }
      let passwordHash: string | undefined;
      if (currentPassword !== undefined && newPassword !== undefined) {
        // Guessing the current password must be limited and audited like login:
        // a stolen session must not be able to brute-force its way to a change.
        const key = `password-change:${auth.user.id}`;
        const tooMany = (blockedUntil: number | undefined): HttpError =>
          new HttpError(429, 'too_many_attempts', 'Too many failed attempts. Try again later.', {
            'Retry-After': String(
              Math.max(1, Math.ceil(((blockedUntil ?? ctx.now()) - ctx.now()) / 1000)),
            ),
          });
        passwordHash = await passwordChangeAttempts.run(key, async () => {
          const status = await ctx.loginLimiter.check(key);
          if (status.blocked) throw tooMany(status.blockedUntil);
          if (!(await verifyPassword(auth.user.passwordHash, currentPassword))) {
            const after = await ctx.loginLimiter.recordFailure(key);
            await audit(ctx, {
              entity: 'user',
              entityId: auth.user.id,
              action: 'user.password.change_failed',
              userId: auth.user.id,
              details: { reason: 'bad_current_password', blocked: after.blocked },
            });
            if (after.blocked) throw tooMany(after.blockedUntil);
            throw badRequest('invalid_current_password', 'The current password is not correct.');
          }
          await ctx.loginLimiter.recordSuccess(key);
          return hashPassword(newPassword);
        });
      }
      const name = displayName?.trim();
      await ctx.store.transaction(async (r) => {
        await r.users.update(auth.user.id, {
          ...(name !== undefined ? { displayName: name } : {}),
          ...(passwordHash !== undefined
            ? { passwordHash, failedLoginCount: 0, lockedUntil: null }
            : {}),
        });
        // Keep this session; every other device has to sign in again with the new password.
        if (passwordHash !== undefined) {
          await r.sessions.deleteOthers(auth.user.id, auth.sessionId);
        }
        await audit(
          ctx,
          {
            entity: 'user',
            entityId: auth.user.id,
            action: passwordHash !== undefined ? 'user.password.change' : 'user.update',
            userId: auth.user.id,
            ...(name !== undefined
              ? { previousValue: { displayName: auth.user.displayName } }
              : {}),
          },
          r,
        );
      });
      const updated = await repos.users.findById(auth.user.id);
      return { user: toPublicUser(updated ?? auth.user) };
    },
  );

  app.get(
    '/api/users/me/sessions',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['users'],
        summary: 'List your own sessions, oldest first',
        response: { 200: sessionListSchema },
      },
    },
    async (request) => {
      const auth = ownAuth(request);
      const sessions = await repos.sessions.listForUser(auth.user.id);
      return {
        sessions: sessions.map((session) => ({
          id: session.id,
          createdAt: session.createdAt,
          lastSeenAt: session.lastSeenAt,
          current: session.id === auth.sessionId,
        })),
      };
    },
  );

  app.post(
    '/api/users/me/sessions/logout-others',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['users'],
        summary:
          'End every other session of your account. Refused on a demo instance (shared accounts).',
        response: { 204: { type: 'null' }, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      rejectInDemoMode('Ending sessions is disabled on a demo instance.');
      const auth = ownAuth(request);
      await repos.sessions.deleteOthers(auth.user.id, auth.sessionId);
      await audit(ctx, {
        entity: 'user',
        entityId: auth.user.id,
        action: 'user.sessions.revoke',
        userId: auth.user.id,
        details: { scope: 'others' },
      });
      return reply.code(204).send();
    },
  );

  app.delete(
    '/api/users/me/sessions',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['users'],
        summary:
          'Log out everywhere, including this session. Refused on a demo instance (shared accounts).',
        response: { 204: { type: 'null' }, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      rejectInDemoMode('Ending sessions is disabled on a demo instance.');
      const auth = ownAuth(request);
      await repos.sessions.deleteByUser(auth.user.id);
      await audit(ctx, {
        entity: 'user',
        entityId: auth.user.id,
        action: 'user.sessions.revoke',
        userId: auth.user.id,
        details: { scope: 'all' },
      });
      void reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.code(204).send();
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

  app.get(
    '/api/users/grants',
    {
      preHandler: manage,
      schema: {
        tags: ['users'],
        summary: 'All timekeeper grants with their event names (administrator)',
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
                    eventName: { type: 'string' },
                    grantedAt: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
    async () => ({ grants: await repos.eventGrants.listAll() }),
  );

  app.post<{ Body: { csv: string } }>(
    '/api/users/import',
    {
      preHandler: manage,
      schema: {
        tags: ['users'],
        summary:
          'Create users from a CSV file (administrator): email, display_name, roles (`;` separated). Existing addresses are skipped; new users get an invitation email.',
        body: {
          type: 'object',
          required: ['csv'],
          additionalProperties: false,
          properties: { csv: { type: 'string', minLength: 1, maxLength: 5 * 1024 * 1024 } },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              total: { type: 'integer' },
              created: { type: 'integer' },
              skipped: { type: 'integer' },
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
        },
      },
    },
    async (request) => {
      const parsed = parseUserCsv(request.body.csv);
      if (!parsed.ok) throw badRequest('invalid_csv', parsed.error);
      const report = {
        total: parsed.rows.length,
        created: 0,
        skipped: 0,
        rejected: [...parsed.errors],
      };
      const invited: UserRow[] = [];
      // Invited accounts cannot log in until the link is used; the placeholder is random
      // and never shown. One hash is enough for all rows of this import.
      const placeholderHash = await hashPassword(randomBytes(32).toString('hex'));
      for (const row of parsed.rows) {
        const email = normalizeEmail(row.email);
        if ((await repos.users.findByEmail(email)) !== undefined) {
          report.skipped += 1;
          continue;
        }
        const user: UserRow = {
          id: randomUUID(),
          email,
          displayName: row.displayName,
          passwordHash: placeholderHash,
          roles: row.roles,
          active: true,
          failedLoginCount: 0,
          createdAt: ctx.now(),
        };
        try {
          await repos.users.insert(user);
        } catch {
          // Another request created the address between the check and the insert.
          report.skipped += 1;
          continue;
        }
        report.created += 1;
        invited.push(user);
      }
      await audit(ctx, {
        entity: 'user',
        entityId: 'import',
        action: 'user.import',
        userId: request.auth?.user.id,
        details: {
          created: report.created,
          skipped: report.skipped,
          rejected: report.rejected.length,
        },
      });
      for (const user of invited) await sendResetEmail(ctx, user, 'invitation');
      return report;
    },
  );

  app.get<{
    Querystring: {
      limit?: number;
      offset?: number;
      entity?: string;
      action?: string;
      userId?: string;
      from?: number;
      to?: number;
      q?: string;
    };
  }>(
    '/api/audit-log',
    {
      preHandler: manage,
      schema: {
        tags: ['audit'],
        summary: 'Audit log, newest first (administrator), optionally filtered',
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
            offset: { type: 'integer', minimum: 0, default: 0 },
            entity: { type: 'string', minLength: 1, maxLength: 100 },
            action: { type: 'string', minLength: 1, maxLength: 100 },
            userId: { type: 'string', minLength: 1, maxLength: 100 },
            from: { type: 'integer', minimum: 0 },
            to: { type: 'integer', minimum: 0 },
            q: { type: 'string', minLength: 1, maxLength: 200 },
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
    async (request) => {
      const { limit, offset, entity, action, userId, from, to, q } = request.query;
      return {
        entries: await repos.audit.list({
          limit: limit ?? 100,
          offset: offset ?? 0,
          ...(entity !== undefined ? { entity } : {}),
          ...(action !== undefined ? { action } : {}),
          ...(userId !== undefined ? { userId } : {}),
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          ...(q !== undefined ? { q } : {}),
        }),
      };
    },
  );
}
