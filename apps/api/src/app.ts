/**
 * Fastify server factory (Req 11.1, 11.6, 12.2, 14.4). `buildApp` creates a configured, not yet
 * listening server; `main.ts` starts it. Tests use `app.inject`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptLimiter } from '@open-timing/domain';
import fastifyCookie from '@fastify/cookie';
import fastifySwagger from '@fastify/swagger';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { resolveSession, SESSION_COOKIE } from './auth/sessions.js';
import type { AppConfig } from './config.js';
import type { AppContext } from './context.js';
import { openDatabase } from './db/database.js';
import { migrate } from './db/migrations.js';
import { Store } from './db/repositories.js';
import { EventBus } from './events/event-bus.js';
import { installErrorHandler } from './http/errors.js';
import { createMailer, type Mailer } from './mailer.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerEventRoutes } from './routes/events.js';
import { registerCertificateRoutes } from './routes/certificates.js';
import { registerImportExportRoutes } from './routes/import-export.js';
import { registerPrivacyRoutes } from './routes/privacy.js';
import { registerResultsRoutes } from './routes/results.js';
import { REGISTRATION_RATE_LIMIT, registerRegistrationRoutes } from './routes/registrations.js';
import { registerStartListRoutes } from './routes/start-list.js';
import { registerStreamRoutes } from './routes/stream.js';
import { registerTimeRecordRoutes } from './routes/time-records.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerUserRoutes } from './routes/users.js';

export interface AppDeps {
  /** Use an existing, already migrated store (tests). The app then does not close it. */
  store?: Store;
  mailer?: Mailer;
  /** Epoch milliseconds clock. */
  now?: () => number;
  /** Interval of SSE heartbeat comments in ms (default 15 s). */
  sseHeartbeatMs?: number;
  /** Use an existing event bus (tests observe subscribers). */
  bus?: EventBus;
}

const DEFAULT_SSE_HEARTBEAT_MS = 15_000;

/**
 * Version reported in the OpenAPI document, read from the repository's `package.json`. The API
 * lives two directories below the root (`apps/api/{src,dist}`), both in the repository and in the
 * Docker image and release archive. The version is informational: never fail to start over it.
 */
function readApiVersion(): string {
  try {
    const packageJson = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../package.json',
    );
    const parsed: unknown = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null && 'version' in parsed) {
      const version = (parsed as { version?: unknown }).version;
      if (typeof version === 'string' && version !== '') return version;
    }
  } catch {
    // Fall through to the placeholder below.
  }
  return '0.0.0';
}

const API_VERSION = readApiVersion();

/** Default location of the built PWA: `apps/web/dist`, relative to `apps/api/{src,dist}`. */
export function defaultWebDistDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
}

export async function buildApp(config: AppConfig, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: config.trustProxy,
    // Report every invalid field, not only the first (Req 1.3).
    ajv: { customOptions: { allErrors: true } },
    logger: {
      level: config.logLevel,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
  });

  const now = deps.now ?? Date.now;
  let store = deps.store;
  if (store === undefined) {
    store = new Store(openDatabase(config.database));
    const owned = store;
    app.addHook('onClose', async () => {
      await owned.close();
    });
    try {
      const applied = await migrate(owned.db, undefined, now);
      if (applied.length > 0) app.log.info({ migrations: applied }, 'Database migrations applied');
    } catch (err) {
      await owned.close();
      throw err;
    }
  }

  const ctx: AppContext = {
    config,
    store,
    mailer: deps.mailer ?? createMailer(config.smtp, app.log),
    now,
    loginLimiter: new AttemptLimiter({ now }),
    resetLimiter: new AttemptLimiter({ now, maxFailures: 3 }),
    registrationLimiter: new AttemptLimiter({ now, maxFailures: REGISTRATION_RATE_LIMIT }),
    accessLimiter: new AttemptLimiter({ now }),
    log: app.log,
    bus: deps.bus ?? new EventBus(),
    sseHeartbeatMs: deps.sseHeartbeatMs ?? DEFAULT_SSE_HEARTBEAT_MS,
  };
  // Open SSE streams never finish on their own; end them so that closing the server completes.
  app.addHook('preClose', () => {
    ctx.bus.closeAll();
  });

  installErrorHandler(app);
  await app.register(fastifyCookie);
  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'open-timing API',
        description: 'Self-hosted sports timekeeping.',
        version: API_VERSION,
      },
      components: {
        securitySchemes: {
          sessionCookie: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
          bearer: { type: 'http', scheme: 'bearer' },
        },
      },
      security: [{ sessionCookie: [] }, { bearer: [] }],
    },
  });

  app.decorateRequest('auth', null);
  app.decorateRequest('receivedAt', 0);
  app.addHook('onRequest', async (request) => {
    request.receivedAt = now();
    if (!request.url.startsWith('/api/')) return;
    const header = request.headers.authorization;
    const bearer = header?.startsWith('Bearer ') === true ? header.slice(7).trim() : undefined;
    const token = bearer ?? request.cookies[SESSION_COOKIE];
    request.auth = token !== undefined && token !== '' ? await resolveSession(ctx, token) : null;
  });
  app.addHook('onSend', async (request, reply) => {
    void reply.header('X-Content-Type-Options', 'nosniff');
    if (request.url.startsWith('/api/')) void reply.header('Cache-Control', 'no-store');
  });

  registerHealthRoutes(app, ctx);
  registerAuthRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerEventRoutes(app, ctx);
  registerRegistrationRoutes(app, ctx);
  registerStartListRoutes(app, ctx);
  registerImportExportRoutes(app, ctx);
  registerTimeRecordRoutes(app, ctx);
  registerStreamRoutes(app, ctx);
  registerResultsRoutes(app, ctx);
  registerCertificateRoutes(app, ctx);
  registerPrivacyRoutes(app, ctx);

  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());

  // Version and revision for the page footer (public, no secrets).
  app.get(
    '/api/meta',
    {
      schema: {
        tags: ['meta'],
        summary: 'Version and revision of the running instance',
        response: {
          200: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              /** Git commit of the build; absent outside Docker builds. */
              revision: { type: 'string', nullable: true },
            },
          },
        },
        security: [],
      },
    },
    () => ({
      version: API_VERSION,
      ...(process.env['REVISION'] !== undefined && process.env['REVISION'] !== ''
        ? { revision: process.env['REVISION'] }
        : { revision: null }),
    }),
  );

  registerStatic(app, config);
  return app;
}

/** Serves the built PWA when present, with an index.html fallback for client-side routes. */
function registerStatic(app: FastifyInstance, config: AppConfig): void {
  const root = config.webDistDir ?? defaultWebDistDir();
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    app.log.info({ root }, 'Web frontend not found; serving the API only');
    setJsonNotFound(app);
    return;
  }
  const hasIndex = fs.existsSync(path.join(root, 'index.html'));
  void app.register(fastifyStatic, { root, wildcard: false, index: ['index.html'] });
  app.get('/*', { schema: { hide: true } }, async (request, reply) => {
    const pathname = request.url.split('?')[0] ?? '/';
    if (pathname.startsWith('/api/')) return notFoundReply(reply);
    const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.resolve(root, relative);
    if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return reply.sendFile(relative);
    }
    // Paths with an extension are missing assets, not client-side routes.
    if (hasIndex && path.extname(pathname) === '') return reply.sendFile('index.html');
    return notFoundReply(reply);
  });
  setJsonNotFound(app);
}

function notFoundReply(reply: import('fastify').FastifyReply) {
  return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
}

function setJsonNotFound(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => notFoundReply(reply));
}
