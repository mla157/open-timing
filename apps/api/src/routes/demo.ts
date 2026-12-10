/**
 * Demo mode (roadmap 7.1): the status of the demo, one-click sign-in as a demo account and the
 * reset. Every route works only when the instance runs with `DEMO_MODE=true`; the reset wipes the
 * whole database and must never be reachable on a real instance.
 */
import type { FastifyInstance } from 'fastify';
import { createSession } from '../auth/sessions.js';
import {
  DEMO_ACCOUNTS,
  DEMO_EVENT_ID,
  DEMO_PASSWORD,
  resetDemoData,
  type DemoRole,
} from '../demo.js';
import { toPublicUser, type AppContext } from '../context.js';
import { HttpError, errorResponseSchema, notFound } from '../http/errors.js';
import { publicUserSchema, setSessionCookie } from './auth.js';

/** At most one reset per this period, so a demo instance is not wiped by a refresh loop. */
export const DEMO_RESET_COOLDOWN_MS = 10_000;

const accountSchema = {
  type: 'object',
  properties: {
    role: { type: 'string', enum: DEMO_ACCOUNTS.map((a) => a.role) },
    email: { type: 'string' },
    password: { type: 'string' },
  },
} as const;

const demoStatusSchema = {
  type: 'object',
  properties: {
    enabled: { type: 'boolean' },
    eventId: { type: 'string' },
    accounts: { type: 'array', items: accountSchema },
  },
} as const;

const sessionResponse = { type: 'object', properties: { user: publicUserSchema } } as const;

export function registerDemoRoutes(app: FastifyInstance, ctx: AppContext): void {
  const enabled = ctx.config.demoMode;
  let lastReset: number | undefined;

  const requireDemoMode = (): void => {
    if (!enabled) throw notFound('Demo mode is not enabled on this instance.');
  };

  app.get(
    '/api/demo',
    {
      schema: {
        tags: ['demo'],
        summary: 'Whether this instance runs in demo mode, and the demo accounts',
        response: { 200: demoStatusSchema },
        security: [],
      },
    },
    () => ({
      enabled,
      ...(enabled
        ? {
            eventId: DEMO_EVENT_ID,
            accounts: DEMO_ACCOUNTS.map((account) => ({
              role: account.role,
              email: account.email,
              password: DEMO_PASSWORD,
            })),
          }
        : {}),
    }),
  );

  app.post<{ Body: { role: DemoRole } }>(
    '/api/demo/session',
    {
      schema: {
        tags: ['demo'],
        summary: 'Sign in as a demo account (only in demo mode)',
        body: {
          type: 'object',
          required: ['role'],
          additionalProperties: false,
          properties: { role: { type: 'string', enum: DEMO_ACCOUNTS.map((a) => a.role) } },
        },
        response: { 200: sessionResponse, 404: errorResponseSchema },
        security: [],
      },
    },
    async (request, reply) => {
      requireDemoMode();
      const account = DEMO_ACCOUNTS.find((a) => a.role === request.body.role);
      const user =
        account === undefined ? undefined : await ctx.store.repos.users.findById(account.id);
      if (user === undefined) throw notFound('Demo account not found.');
      const token = await createSession(ctx, user.id);
      setSessionCookie(ctx, reply, token);
      return { user: toPublicUser(user) };
    },
  );

  app.post(
    '/api/demo/reset',
    {
      schema: {
        tags: ['demo'],
        summary: 'Reset the demo data and sign in as the demo administrator (only in demo mode)',
        response: { 200: sessionResponse, 404: errorResponseSchema, 429: errorResponseSchema },
        security: [],
      },
    },
    async (_request, reply) => {
      requireDemoMode();
      const now = ctx.now();
      if (lastReset !== undefined && now - lastReset < DEMO_RESET_COOLDOWN_MS) {
        const seconds = Math.ceil((DEMO_RESET_COOLDOWN_MS - (now - lastReset)) / 1000);
        throw new HttpError(429, 'too_many_requests', 'The demo was just reset. Try again later.', {
          'Retry-After': String(seconds),
        });
      }
      lastReset = now;
      await resetDemoData(ctx);
      const admin = await ctx.store.repos.users.findById(DEMO_ACCOUNTS[0].id);
      if (admin === undefined) throw notFound('Demo account not found.');
      // The reset ended every session; hand the caller a fresh one.
      const token = await createSession(ctx, admin.id);
      setSessionCookie(ctx, reply, token);
      return { user: toPublicUser(admin) };
    },
  );
}
