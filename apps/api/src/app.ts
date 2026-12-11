/**
 * Fastify server factory (Req 11.1, 11.6, 12.2, 14.4). `buildApp` creates a configured, not yet
 * listening server; `main.ts` starts it. Tests use `app.inject`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptLimiter, type AttemptLimiterOptions } from '@open-timing/domain';
import fastifyCookie from '@fastify/cookie';
import fastifySwagger from '@fastify/swagger';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { createBackup, pruneBackups } from './backup.js';
import { PersistentAttemptLimiter, type AttemptLimiterLike } from './auth/limiter.js';
import { resolveSession, SESSION_COOKIE } from './auth/sessions.js';
import type { AppConfig } from './config.js';
import type { AppContext } from './context.js';
import { openDatabase } from './db/database.js';
import { appliedMigrationIds, migrate, pendingMigrations } from './db/migrations.js';
import { Store } from './db/repositories.js';
import { ensureDemoData } from './demo.js';
import { EventBus } from './events/event-bus.js';
import { HttpError, installErrorHandler } from './http/errors.js';
import { createMailer, type Mailer } from './mailer.js';
import { registerBackupRoutes } from './routes/backups.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerEventRoutes } from './routes/events.js';
import { CERTIFICATE_RATE_LIMIT, registerCertificateRoutes } from './routes/certificates.js';
import { registerDemoRoutes } from './routes/demo.js';
import { registerImportExportRoutes } from './routes/import-export.js';
import { registerPrivacyRoutes } from './routes/privacy.js';
import { registerPublicEventRoutes } from './routes/public-events.js';
import { registerResultsRoutes } from './routes/results.js';
import { REGISTRATION_RATE_LIMIT, registerRegistrationRoutes } from './routes/registrations.js';
import { registerSeriesRoutes } from './routes/series.js';
import { registerStartListRoutes } from './routes/start-list.js';
import { registerStreamRoutes } from './routes/stream.js';
import { registerTimeRecordRoutes } from './routes/time-records.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerOpsRoutes } from './routes/ops.js';
import { registerUserRoutes } from './routes/users.js';
import { readApiVersion } from './version.js';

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
 * Content Security Policy for the same-origin PWA and API: the built app loads
 * only its own scripts/styles (no inline script or style attributes), fetches
 * and the SSE stream stay on this origin, and framing is denied entirely.
 * `blob:` covers object URLs the UI creates for downloads/image previews.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
].join('; ');

/** Powerful features the app never uses; clipboard writing (copy buttons) stays allowed. */
const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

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
      // Protect existing data before a migration changes the schema (Req 11.7). A brand-new
      // database has nothing to lose, so it gets no backup.
      const alreadyApplied = await appliedMigrationIds(owned.db);
      const pending = await pendingMigrations(owned.db);
      if (alreadyApplied.length > 0 && pending.length > 0 && config.backupGenerations > 0) {
        const backup = await createBackup(owned.db, config.dataDir, now());
        const removed = pruneBackups(config.dataDir, config.backupGenerations);
        app.log.info(
          { backup: backup.filename, removed },
          'Database backup created before migration',
        );
      }
      const applied = await migrate(owned.db, undefined, now);
      if (applied.length > 0) app.log.info({ migrations: applied }, 'Database migrations applied');
    } catch (err) {
      await owned.close();
      throw err;
    }
  }

  const makeLimiter = async (
    options: Omit<AttemptLimiterOptions, 'now'>,
  ): Promise<AttemptLimiterLike> =>
    config.rateLimitStore === 'database'
      ? PersistentAttemptLimiter.load({ ...options, now }, store.repos.rateLimits, (error) => {
          app.log.error({ err: error }, 'Persisting rate limit failed');
        })
      : new AttemptLimiter({ ...options, now });

  const ctx: AppContext = {
    config,
    store,
    mailer: deps.mailer ?? createMailer(config.smtp, app.log),
    now,
    loginLimiter: await makeLimiter({}),
    resetLimiter: await makeLimiter({ maxFailures: 3 }),
    registrationLimiter: await makeLimiter({ maxFailures: REGISTRATION_RATE_LIMIT }),
    accessLimiter: await makeLimiter({}),
    certificateLimiter: await makeLimiter({ maxFailures: CERTIFICATE_RATE_LIMIT }),
    log: app.log,
    bus: deps.bus ?? new EventBus(),
    sseHeartbeatMs: deps.sseHeartbeatMs ?? DEFAULT_SSE_HEARTBEAT_MS,
  };
  // Open SSE streams never finish on their own; end them so that closing the server completes.
  app.addHook('preClose', () => {
    ctx.bus.closeAll();
  });
  // A demo instance always starts with the sandbox data, whatever a visitor did before.
  if (config.demoMode) await ensureDemoData(ctx);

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
    assertSameOrigin(request, config);
    const header = request.headers.authorization;
    const bearer = header?.startsWith('Bearer ') === true ? header.slice(7).trim() : undefined;
    const token = bearer ?? request.cookies[SESSION_COOKIE];
    request.auth = token !== undefined && token !== '' ? await resolveSession(ctx, token) : null;
  });
  app.addHook('onSend', async (request, reply) => {
    void reply.header('X-Content-Type-Options', 'nosniff');
    void reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    void reply.header('X-Frame-Options', 'DENY');
    void reply.header('Referrer-Policy', 'no-referrer');
    void reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    if (config.publicUrl.startsWith('https:')) {
      void reply.header('Strict-Transport-Security', 'max-age=31536000');
    }
    if (request.url.startsWith('/api/')) void reply.header('Cache-Control', 'no-store');
  });

  registerHealthRoutes(app, ctx);
  registerDemoRoutes(app, ctx);
  registerOpsRoutes(app, ctx);
  registerBackupRoutes(app, ctx);
  registerAuthRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerEventRoutes(app, ctx);
  registerRegistrationRoutes(app, ctx);
  registerStartListRoutes(app, ctx);
  registerImportExportRoutes(app, ctx);
  registerTimeRecordRoutes(app, ctx);
  registerStreamRoutes(app, ctx);
  registerResultsRoutes(app, ctx);
  registerSeriesRoutes(app, ctx);
  registerCertificateRoutes(app, ctx);
  registerPrivacyRoutes(app, ctx);
  registerPublicEventRoutes(app, ctx);

  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());

  // Version, revision and the operator's legal notice for the page footer (public, no secrets).
  app.get(
    '/api/meta',
    {
      schema: {
        tags: ['meta'],
        summary: 'Version, revision and legal notice of the running instance',
        response: {
          200: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              /** Git commit of the build; absent outside Docker builds. */
              revision: { type: 'string', nullable: true },
              /** Impressum details; null when the operator has not configured them. */
              legal: { type: 'object', nullable: true, additionalProperties: true },
            },
          },
        },
        security: [],
      },
    },
    () => ({
      version: API_VERSION,
      revision:
        process.env['REVISION'] !== undefined && process.env['REVISION'] !== ''
          ? process.env['REVISION']
          : null,
      legal: config.legal ?? null,
    }),
  );

  registerStatic(app, config);
  return app;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Second CSRF layer next to the session cookie's `SameSite=Strict`: a mutating
 * API request that carries an `Origin` header must come from this instance's
 * own origin (the configured public URL, or the host/protocol the request
 * itself arrived on — the latter covers direct access and proxies that do
 * not rewrite the public URL). Requests without an Origin (non-browser
 * clients, the listener) are unaffected; Fetch Metadata still stops the
 * `cross-site` case on its own.
 */
function assertSameOrigin(request: import('fastify').FastifyRequest, config: AppConfig): void {
  if (!MUTATING_METHODS.has(request.method)) return;
  const origin = request.headers.origin;
  if (origin !== undefined) {
    const expected = new Set<string>();
    try {
      expected.add(new URL(config.publicUrl).origin);
    } catch {
      // loadConfig guarantees a valid PUBLIC_URL; ignore defensively.
    }
    const host = request.headers.host;
    if (host !== undefined) expected.add(`${request.protocol}://${host}`);
    if (!expected.has(origin)) {
      throw new HttpError(403, 'invalid_origin', 'Cross-origin requests are not allowed.');
    }
    return;
  }
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    throw new HttpError(403, 'invalid_origin', 'Cross-origin requests are not allowed.');
  }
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
