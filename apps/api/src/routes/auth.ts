/** First-run setup, login/logout, and password reset (Req 10.2-10.7, 10.9, 10.10). */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { audit } from '../audit.js';
import {
  hashPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyPassword,
} from '../auth/passwords.js';
import { requireAuth } from '../auth/guards.js';
import {
  createSession,
  endSession,
  newToken,
  sha256Hex,
  SESSION_COOKIE,
} from '../auth/sessions.js';
import { toPublicUser, type AppContext, type PublicUser } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { badRequest, conflict, errorResponseSchema, HttpError } from '../http/errors.js';
import { KeyedSerializer } from '../http/serialize.js';

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const GENERIC_LOGIN_ERROR = 'Invalid email or password.';

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const emailSchema = { type: 'string', format: 'email', maxLength: 254 } as const;
const passwordSchema = {
  type: 'string',
  minLength: PASSWORD_MIN_LENGTH,
  maxLength: PASSWORD_MAX_LENGTH,
} as const;
const displayNameSchema = { type: 'string', minLength: 1, maxLength: 100 } as const;

export const publicUserSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    displayName: { type: 'string' },
    roles: {
      type: 'array',
      items: { type: 'string', enum: ['administrator', 'organizer', 'timekeeper'] },
    },
    active: { type: 'boolean' },
    failedLoginCount: { type: 'integer' },
    lockedUntil: { type: 'integer' },
    createdAt: { type: 'integer' },
  },
} as const;

let dummyHash: Promise<string> | undefined;
/** Verified against when the account does not exist, so response time does not reveal it. */
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomUUID());
  return dummyHash;
}

export function setSessionCookie(ctx: AppContext, reply: FastifyReply, token: string): void {
  void reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: ctx.config.publicUrl.startsWith('https:'),
    path: '/',
    maxAge: Math.floor(ctx.config.sessionTimeoutMs / 1000),
  });
}

/** Sends a password-reset (or invitation) email. Failures are logged, never thrown. */
export async function sendResetEmail(
  ctx: AppContext,
  user: { id: string; email: string; displayName: string },
  kind: 'reset' | 'invitation',
): Promise<void> {
  const token = newToken();
  const now = ctx.now();
  const repos = ctx.store.repos;
  await repos.passwordResetTokens.invalidateForUser(user.id, now);
  await repos.passwordResetTokens.insert({
    id: sha256Hex(token),
    userId: user.id,
    createdAt: now,
    expiresAt: now + PASSWORD_RESET_TTL_MS,
  });
  const link = `${ctx.config.publicUrl}/reset-password?token=${token}`;
  const intro =
    kind === 'invitation'
      ? 'An account was created for you in open-timing. Set your password with this link:'
      : 'A password reset was requested for your open-timing account. Set a new password with this link:';
  try {
    await ctx.mailer.send({
      to: user.email,
      subject:
        kind === 'invitation' ? 'Your open-timing account' : 'Reset your open-timing password',
      text: `Hello ${user.displayName},\n\n${intro}\n\n${link}\n\nThe link can be used once and expires in 60 minutes. If you did not expect this email, ignore it.\n`,
    });
  } catch (err) {
    ctx.log.error({ err, userId: user.id }, 'Sending password email failed');
  }
}

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  const loginAttempts = new KeyedSerializer();

  app.get(
    '/api/setup/status',
    {
      schema: {
        tags: ['setup'],
        summary: 'Whether the first administrator still has to be created',
        response: { 200: { type: 'object', properties: { setupRequired: { type: 'boolean' } } } },
      },
    },
    async () => ({ setupRequired: (await ctx.store.repos.users.count()) === 0 }),
  );

  app.post<{ Body: { email: string; displayName: string; password: string } }>(
    '/api/setup/admin',
    {
      schema: {
        tags: ['setup'],
        summary: 'Create the first administrator (only while no user exists)',
        body: {
          type: 'object',
          required: ['email', 'displayName', 'password'],
          additionalProperties: false,
          properties: {
            email: emailSchema,
            displayName: displayNameSchema,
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
      const passwordHash = await hashPassword(request.body.password);
      const now = ctx.now();
      const user = {
        id: randomUUID(),
        email: normalizeEmail(request.body.email),
        displayName: request.body.displayName.trim(),
        passwordHash,
        roles: ['administrator' as const],
        active: true,
        failedLoginCount: 0,
        createdAt: now,
      };
      const token = await ctx.store.db.transaction(async (tx) => {
        if (tx.dialect === 'postgres') await tx.run('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        const repos = createRepositories(tx);
        if ((await repos.users.count()) > 0) {
          throw conflict('setup_already_completed', 'The first administrator already exists.');
        }
        await repos.users.insert(user);
        await audit(
          ctx,
          { entity: 'user', entityId: user.id, action: 'setup.admin', userId: user.id },
          repos,
        );
        return createSession(ctx, user.id, repos);
      });
      setSessionCookie(ctx, reply, token);
      return reply.code(201).send({ user: toPublicUser(user) });
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    '/api/auth/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Log in and start a session',
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', maxLength: 254 },
            password: { type: 'string', maxLength: PASSWORD_MAX_LENGTH },
          },
        },
        response: {
          200: { type: 'object', properties: { user: publicUserSchema } },
          401: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const key = `login:${email}`;
      // Check, verify and count run one at a time per account. Otherwise parallel guesses all
      // pass the limiter check before the first failure is counted (Req 10.5).
      const user = await loginAttempts.run(key, async () => {
        const status = await ctx.loginLimiter.check(key);
        if (status.blocked) {
          const seconds = Math.max(
            1,
            Math.ceil(((status.blockedUntil ?? ctx.now()) - ctx.now()) / 1000),
          );
          throw new HttpError(
            429,
            'too_many_attempts',
            'Too many failed attempts. Try again later.',
            { 'Retry-After': String(seconds) },
          );
        }
        const found = await ctx.store.repos.users.findByEmail(email);
        const hash = found?.passwordHash ?? (await getDummyHash());
        const passwordOk = await verifyPassword(hash, request.body.password);
        if (found === undefined || !passwordOk || !found.active) {
          const after = await ctx.loginLimiter.recordFailure(key);
          if (found !== undefined) {
            await ctx.store.repos.users.update(found.id, {
              failedLoginCount: found.failedLoginCount + 1,
              lockedUntil: after.blocked ? (after.blockedUntil ?? null) : null,
            });
          }
          await audit(ctx, {
            entity: 'user',
            entityId: found?.id ?? 'unknown',
            action: after.blocked ? 'login.lockout' : 'login.failure',
            details: {
              reason:
                found === undefined
                  ? 'unknown_account'
                  : !found.active
                    ? 'inactive'
                    : 'bad_password',
            },
          });
          throw new HttpError(401, 'invalid_credentials', GENERIC_LOGIN_ERROR);
        }
        await ctx.loginLimiter.recordSuccess(key);
        return found;
      });
      await ctx.store.repos.sessions.deleteIdleBefore(ctx.now() - ctx.config.sessionTimeoutMs);
      await ctx.store.repos.users.update(user.id, { failedLoginCount: 0, lockedUntil: null });
      const token = await createSession(ctx, user.id);
      await audit(ctx, {
        entity: 'user',
        entityId: user.id,
        action: 'login.success',
        userId: user.id,
      });
      setSessionCookie(ctx, reply, token);
      return { user: toPublicUser({ ...user, failedLoginCount: 0 }) };
    },
  );

  app.post(
    '/api/auth/logout',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['auth'],
        summary: 'End the current session',
        response: { 204: { type: 'null' } },
      },
    },
    async (request, reply) => {
      const auth = request.auth;
      if (auth !== null) {
        await endSession(ctx, auth.sessionId);
        await audit(ctx, {
          entity: 'user',
          entityId: auth.user.id,
          action: 'logout',
          userId: auth.user.id,
        });
      }
      void reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/auth/me',
    {
      preHandler: requireAuth,
      schema: {
        tags: ['auth'],
        summary: 'The authenticated user',
        response: {
          200: {
            type: 'object',
            properties: {
              user: publicUserSchema,
              eventGrants: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
    (request): { user: PublicUser; eventGrants: string[] } => {
      const auth = request.auth;
      if (auth === null) throw new HttpError(401, 'unauthorized', 'Authentication required.');
      return { user: toPublicUser(auth.user), eventGrants: [...auth.principal.eventGrants] };
    },
  );

  app.post<{ Body: { email: string } }>(
    '/api/auth/password-reset/request',
    {
      schema: {
        tags: ['auth'],
        summary: 'Request a password-reset link by email (always answers 202)',
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: { email: { type: 'string', maxLength: 254 } },
        },
        response: { 202: { type: 'object', properties: { message: { type: 'string' } } } },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      // Same answer whether or not the account exists (Req 10.4).
      const throttled = (await ctx.resetLimiter.recordFailure(`reset:${email}`)).blocked;
      const user = await ctx.store.repos.users.findByEmail(email);
      if (user !== undefined && user.active && !throttled) {
        await sendResetEmail(ctx, user, 'reset');
        await audit(ctx, { entity: 'user', entityId: user.id, action: 'password.reset.request' });
      }
      return reply
        .code(202)
        .send({ message: 'If the account exists, an email with a reset link has been sent.' });
    },
  );

  app.post<{ Body: { token: string; password: string } }>(
    '/api/auth/password-reset/confirm',
    {
      schema: {
        tags: ['auth'],
        summary: 'Set a new password with a single-use reset token',
        body: {
          type: 'object',
          required: ['token', 'password'],
          additionalProperties: false,
          properties: {
            token: { type: 'string', minLength: 1, maxLength: 200 },
            password: passwordSchema,
          },
        },
        response: { 204: { type: 'null' }, 400: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const invalid = badRequest(
        'invalid_or_expired_token',
        'The reset link is invalid or has expired.',
      );
      const id = sha256Hex(request.body.token);
      const record = await ctx.store.repos.passwordResetTokens.find(id);
      if (record === undefined || record.usedAt !== undefined || record.expiresAt <= ctx.now()) {
        throw invalid;
      }
      const passwordHash = await hashPassword(request.body.password);
      await ctx.store.transaction(async (repos) => {
        // consume() succeeds for exactly one caller, which makes the token single-use.
        if (!(await repos.passwordResetTokens.consume(id, ctx.now()))) throw invalid;
        await repos.users.update(record.userId, {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
        });
        await repos.sessions.deleteByUser(record.userId);
        await audit(
          ctx,
          { entity: 'user', entityId: record.userId, action: 'password.reset.complete' },
          repos,
        );
      });
      const user = await ctx.store.repos.users.findById(record.userId);
      if (user !== undefined) await ctx.loginLimiter.recordSuccess(`login:${user.email}`);
      return reply.code(204).send();
    },
  );
}
