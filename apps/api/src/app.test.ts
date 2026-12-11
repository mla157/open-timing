import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN,
  cookieFrom,
  createTestApp,
  login,
  POSTGRES_URL,
  setupAdmin,
  type DbKind,
  type TestApp,
} from './test-helpers.js';
import { GENERIC_LOGIN_ERROR } from './routes/auth.js';
import { SESSION_COOKIE } from './auth/sessions.js';
import { buildApp } from './app.js';
import { PUBLIC_READ_RATE_LIMIT } from './http/rate-limit.js';
import { Store } from './db/repositories.js';

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`API server (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });
    const create = async (env: Record<string, string> = {}): Promise<TestApp> => {
      t = await createTestApp(kind, env);
      return t;
    };

    // --- 9.1 bootstrap -------------------------------------------------------------------
    describe('bootstrap', () => {
      it('reports health with a reachable database (Req 11.6)', async () => {
        const { app } = await create();
        const res = await app.inject({ method: 'GET', url: '/health' });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toEqual({ status: 'ok', api: 'ok', database: 'ok' });
      });

      it('reports degraded status when the database is unreachable (Req 11.6)', async () => {
        const { app } = await create();
        // Close the database underneath the running app.
        await (t as TestApp).db.close();
        const res = await app.inject({ method: 'GET', url: '/health' });
        expect(res.statusCode).toBe(503);
        expect(res.json()).toMatchObject({ status: 'degraded', database: 'unreachable' });
      });

      it('serves an OpenAPI document generated from the route schemas (Req 14.4)', async () => {
        const { app } = await create();
        const res = await app.inject({ method: 'GET', url: '/api/openapi.json' });
        expect(res.statusCode).toBe(200);
        const doc = res.json<{
          openapi: string;
          info: { version: string };
          paths: Record<string, unknown>;
        }>();
        expect(doc.openapi).toMatch(/^3\./);
        const { version } = JSON.parse(
          fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
        ) as { version: string };
        expect(doc.info.version).toBe(version);
        expect(Object.keys(doc.paths)).toEqual(
          expect.arrayContaining(['/health', '/api/auth/login', '/api/users', '/api/setup/admin']),
        );
      });

      it('reports version, revision and legal notice for the page footer', async () => {
        const { app } = await create();
        const res = await app.inject({ method: 'GET', url: '/api/meta' });
        expect(res.statusCode).toBe(200);
        const body = res.json<{ version: string; revision: string | null; legal: unknown }>();
        const { version } = JSON.parse(
          fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
        ) as { version: string };
        expect(body.version).toBe(version);
        // The test environment is not a Docker build, so there is no revision.
        expect(body.revision).toBeNull();
        // Without LEGAL_* variables there is no Impressum to show.
        expect(body.legal).toBeNull();
      });

      it('serves the configured Impressum details', async () => {
        const { app } = await create({
          LEGAL_PROVIDER_NAME: 'Radsportverein Musterstadt e.V.',
          LEGAL_STREET: 'Musterstraße 1',
          LEGAL_POSTAL_CODE: '12345',
          LEGAL_CITY: 'Musterstadt',
          LEGAL_EMAIL: 'info@example.org',
        });
        const res = await app.inject({ method: 'GET', url: '/api/meta' });
        expect(res.statusCode).toBe(200);
        expect(res.json<{ legal: unknown }>().legal).toEqual({
          providerName: 'Radsportverein Musterstadt e.V.',
          street: 'Musterstraße 1',
          postalCode: '12345',
          city: 'Musterstadt',
          country: 'Deutschland',
          email: 'info@example.org',
        });
      });

      it('rejects invalid input with a list of invalid fields (Req 1.3, 12.2)', async () => {
        const { app } = await create();
        const res = await app.inject({
          method: 'POST',
          url: '/api/setup/admin',
          payload: { email: 'not-an-email', displayName: '', password: 'short', extra: 1 },
        });
        expect(res.statusCode).toBe(400);
        const body = res.json<{ error: string; fields: { field: string }[] }>();
        expect(body.error).toBe('validation_error');
        expect(body.fields.map((f) => f.field)).toEqual(
          expect.arrayContaining(['email', 'displayName', 'password']),
        );
      });

      it('sets security headers on API and page responses, HSTS only for https', async () => {
        const http = await create();
        const res = await http.app.inject({ method: 'GET', url: '/api/meta' });
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['content-security-policy']).toContain("default-src 'self'");
        expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
        expect(res.headers['x-frame-options']).toBe('DENY');
        expect(res.headers['referrer-policy']).toBe('no-referrer');
        expect(res.headers['permissions-policy']).toContain('camera=()');
        expect(res.headers['strict-transport-security']).toBeUndefined();

        const https = await create({ PUBLIC_URL: 'https://timing.example.org' });
        const secure = await https.app.inject({ method: 'GET', url: '/health' });
        expect(secure.headers['strict-transport-security']).toBe('max-age=31536000');
      });

      it('rate limits public result reads per client address', async () => {
        const { app } = await create();
        const url = '/api/public/events/unknown-event/results';
        for (let i = 0; i < PUBLIC_READ_RATE_LIMIT; i++) {
          expect((await app.inject({ method: 'GET', url })).statusCode).toBe(404);
        }
        const blocked = await app.inject({ method: 'GET', url });
        expect(blocked.statusCode).toBe(429);
        expect(blocked.json()).toMatchObject({ error: 'too_many_requests' });
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      });

      it('answers unknown API paths with a JSON 404', async () => {
        const { app } = await create();
        const res = await app.inject({ method: 'GET', url: '/api/nope' });
        expect(res.statusCode).toBe(404);
        expect(res.json()).toMatchObject({ error: 'not_found' });
      });

      it('serves the built PWA with an index.html fallback when present', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-web-'));
        try {
          fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ot</title>');
          fs.mkdirSync(path.join(dir, 'assets'));
          fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
          const { app } = await create({ WEB_DIST_DIR: dir });
          const root = await app.inject({ method: 'GET', url: '/' });
          expect(root.statusCode).toBe(200);
          expect(root.body).toContain('<title>ot</title>');
          const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
          expect(asset.statusCode).toBe(200);
          const route = await app.inject({ method: 'GET', url: '/events/42/results' });
          expect(route.statusCode).toBe(200);
          expect(route.body).toContain('<title>ot</title>');
          const missing = await app.inject({ method: 'GET', url: '/assets/missing.js' });
          expect(missing.statusCode).toBe(404);
          const api = await app.inject({ method: 'GET', url: '/api/nope' });
          expect(api.statusCode).toBe(404);
          expect(api.headers['content-type']).toContain('application/json');
          const traversal = await app.inject({ method: 'GET', url: '/..%2f..%2fpackage.json' });
          expect(traversal.statusCode).not.toBe(200);
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    });

    // --- 9.2 auth and users ---------------------------------------------------------------
    describe('first-run setup (Req 10.10)', () => {
      it('requires setup until the first administrator exists, then refuses a second', async () => {
        const { app } = await create();
        expect((await app.inject({ method: 'GET', url: '/api/setup/status' })).json()).toEqual({
          setupRequired: true,
        });
        await setupAdmin(t as TestApp);
        expect((await app.inject({ method: 'GET', url: '/api/setup/status' })).json()).toEqual({
          setupRequired: false,
        });
        const again = await app.inject({ method: 'POST', url: '/api/setup/admin', payload: ADMIN });
        expect(again.statusCode).toBe(409);
      });

      it('logs the new administrator in', async () => {
        const { app } = await create();
        const cookie = await setupAdmin(t as TestApp);
        const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        expect(me.statusCode).toBe(200);
        expect(me.json<{ user: { roles: string[] } }>().user.roles).toEqual(['administrator']);
      });
    });

    describe('authentication', () => {
      it('requires authentication for backend functions (Req 10.2)', async () => {
        const { app } = await create();
        for (const url of ['/api/users', '/api/auth/me', '/api/audit-log']) {
          expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
        }
      });

      it('rejects cross-origin mutating requests (CSRF defence in depth)', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        const payload = {
          name: 'Origin Probe',
          date: '2099-01-01',
          location: 'Town',
          registrationDeadline: tt.clock.time + 100_000,
        };
        // A foreign Origin is rejected even with a valid session cookie…
        const forged = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie, origin: 'https://evil.example' },
          payload,
        });
        expect(forged.statusCode).toBe(403);
        expect(forged.json()).toMatchObject({ error: 'invalid_origin' });
        // … including at the login endpoint (login CSRF).
        const loginForged = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/login',
          headers: { origin: 'https://evil.example' },
          payload: { email: ADMIN.email, password: ADMIN.password },
        });
        expect(loginForged.statusCode).toBe(403);
        // Fetch Metadata alone also stops a cross-site mutation without Origin.
        const fetchMeta = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie, 'sec-fetch-site': 'cross-site' },
          payload,
        });
        expect(fetchMeta.statusCode).toBe(403);
        // The app's own origin and origin-less clients keep working.
        const own = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie, origin: 'http://localhost:3000' },
          payload,
        });
        expect(own.statusCode).toBe(201);
        const noOrigin = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie },
          payload: { ...payload, name: 'No Origin Event' },
        });
        expect(noOrigin.statusCode).toBe(201);
        // Safe methods are not affected by the check.
        const read = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie, origin: 'https://evil.example' },
        });
        expect(read.statusCode).toBe(200);
      });

      it('never exposes or stores the password in plaintext (Req 10.6)', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        const list = await tt.app.inject({ method: 'GET', url: '/api/users', headers: { cookie } });
        expect(list.body).not.toContain(ADMIN.password);
        expect(list.body).not.toContain('argon2');
        expect(list.body).not.toContain('passwordHash');
        const audit = await tt.app.inject({
          method: 'GET',
          url: '/api/audit-log',
          headers: { cookie },
        });
        expect(audit.body).not.toContain(ADMIN.password);
      });

      it('returns the same generic error for unknown account and wrong password (Req 10.4)', async () => {
        const tt = await create();
        await setupAdmin(tt);
        const wrong = await login(tt, ADMIN.email, 'definitely wrong password');
        const unknown = await login(tt, 'nobody@example.org', 'definitely wrong password');
        expect(wrong.statusCode).toBe(401);
        expect(unknown.statusCode).toBe(401);
        expect(wrong.json()).toEqual(unknown.json());
        expect(wrong.json<{ message: string }>().message).toBe(GENERIC_LOGIN_ERROR);
        expect(GENERIC_LOGIN_ERROR).not.toMatch(/exist|unknown|not found|no account/i);
      });

      it('creates an HTTP-only session cookie on login and ends it on logout (Req 10.3)', async () => {
        const tt = await create();
        await setupAdmin(tt);
        const res = await login(tt, ADMIN.email.toUpperCase(), ADMIN.password);
        expect(res.statusCode).toBe(200);
        const raw = String(res.headers['set-cookie']);
        expect(raw).toMatch(/HttpOnly/i);
        expect(raw).toMatch(/SameSite=Strict/i);
        const cookie = cookieFrom(res.headers['set-cookie']);
        const out = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/logout',
          headers: { cookie },
        });
        expect(out.statusCode).toBe(204);
        const me = await tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        expect(me.statusCode).toBe(401);
      });

      it('accepts the session token as a bearer token', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        const token = cookie.slice(SESSION_COOKIE.length + 1);
        const me = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { authorization: `Bearer ${token}` },
        });
        expect(me.statusCode).toBe(200);
      });

      it('expires a session after the inactivity period and extends it by activity (Req 10.3)', async () => {
        const tt = await create({ SESSION_TIMEOUT_MINUTES: '30' });
        const cookie = await setupAdmin(tt);
        const call = () =>
          tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        tt.clock.advance(20 * 60_000);
        expect((await call()).statusCode).toBe(200);
        tt.clock.advance(20 * 60_000); // 40 min since login, 20 since last activity
        expect((await call()).statusCode).toBe(200);
        tt.clock.advance(31 * 60_000);
        expect((await call()).statusCode).toBe(401);
        tt.clock.advance(1000);
        expect((await call()).statusCode).toBe(401);
      });

      it('ends a session at the absolute lifetime even when it stays active', async () => {
        const tt = await create({
          SESSION_TIMEOUT_MINUTES: '30',
          SESSION_ABSOLUTE_TIMEOUT_MINUTES: '120',
        });
        const cookie = await setupAdmin(tt);
        const call = () =>
          tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        // Keep the session busy well inside the inactivity window…
        for (let i = 0; i < 6; i++) {
          tt.clock.advance(20 * 60_000);
          expect((await call()).statusCode).toBe(200);
        }
        // …at exactly 120 minutes it is still valid; one minute later the
        // absolute lifetime (from login) ends it despite the activity.
        tt.clock.advance(60_000);
        expect((await call()).statusCode).toBe(401);
      });

      it('locks login for 10 minutes after more than 5 failures (Req 10.5)', async () => {
        const tt = await create();
        await setupAdmin(tt);
        for (let i = 0; i < 5; i++) {
          expect((await login(tt, ADMIN.email, 'wrong password!!')).statusCode).toBe(401);
        }
        // The sixth failure triggers the lock.
        expect((await login(tt, ADMIN.email, 'wrong password!!')).statusCode).toBe(401);
        const blocked = await login(tt, ADMIN.email, ADMIN.password);
        expect(blocked.statusCode).toBe(429);
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
        tt.clock.advance(9 * 60_000);
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(429);
        tt.clock.advance(61_000);
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(200);
      });

      it('counts parallel wrong guesses, so a burst cannot bypass the lockout (Req 10.5)', async () => {
        const tt = await create();
        await setupAdmin(tt);
        const burst = await Promise.all(
          Array.from({ length: 12 }, () => login(tt, ADMIN.email, 'wrong password!!')),
        );
        const codes = burst.map((r) => r.statusCode);
        // Exactly six guesses are evaluated (the sixth triggers the lock); the rest are refused.
        expect(codes.filter((c) => c === 401)).toHaveLength(6);
        expect(codes.filter((c) => c === 429)).toHaveLength(6);
        // The correct password is refused while locked.
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(429);
      });

      it('locks unknown accounts the same way, hiding which accounts exist (Req 10.4, 10.5)', async () => {
        const tt = await create();
        await setupAdmin(tt);
        for (let i = 0; i < 6; i++) await login(tt, 'ghost@example.org', 'wrong password!!');
        expect((await login(tt, 'ghost@example.org', 'wrong password!!')).statusCode).toBe(429);
      });

      it('keeps the lockout across a restart when counters are stored in the database (roadmap 4.5)', async () => {
        const tt = await create({ RATE_LIMIT_STORE: 'database' });
        await setupAdmin(tt);
        for (let i = 0; i < 6; i++) await login(tt, ADMIN.email, 'wrong password!!');
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(429);

        // A second app on the same database stands in for a restart of the server.
        const restarted = await buildApp(tt.config, {
          store: new Store(tt.db),
          mailer: tt.mailer,
          now: tt.clock.now,
        });
        try {
          const res = await restarted.inject({
            method: 'POST',
            url: '/api/auth/login',
            payload: { email: ADMIN.email, password: ADMIN.password },
          });
          expect(res.statusCode).toBe(429);
        } finally {
          await restarted.close();
        }
      });
    });

    describe('user management and authorization', () => {
      async function createUser(
        tt: TestApp,
        cookie: string,
        email: string,
        roles: string[],
        password = 'a long enough password',
      ) {
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie },
          payload: { email, displayName: email.split('@')[0], roles, password },
        });
        expect(res.statusCode).toBe(201);
        return res.json<{ user: { id: string } }>().user;
      }

      it('lets an administrator create, list and update users (Req 10.1)', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        const user = await createUser(tt, cookie, 'org@example.org', ['organizer', 'timekeeper']);
        const dup = await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie },
          payload: { email: 'ORG@example.org', displayName: 'x', roles: ['organizer'] },
        });
        expect(dup.statusCode).toBe(409);
        const patched = await tt.app.inject({
          method: 'PATCH',
          url: `/api/users/${user.id}`,
          headers: { cookie },
          payload: { displayName: 'Organizer', roles: ['organizer'] },
        });
        expect(patched.statusCode).toBe(200);
        expect(patched.json<{ user: { roles: string[] } }>().user.roles).toEqual(['organizer']);
        const list = await tt.app.inject({ method: 'GET', url: '/api/users', headers: { cookie } });
        expect(list.json<{ users: unknown[] }>().users).toHaveLength(2);
        const invalidRole = await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie },
          payload: { email: 'z@example.org', displayName: 'z', roles: ['root'] },
        });
        expect(invalidRole.statusCode).toBe(400);
      });

      it('imports users from CSV and lists roles and grants (roadmap 4.4)', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        await createUser(tt, cookie, 'existing@example.org', ['organizer']);
        const csv = [
          'email,display_name,roles',
          'new@example.org,New Person,organizer;timekeeper',
          'existing@example.org,Existing,organizer',
          'broken@example.org,Broken,root',
        ].join('\n');
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/users/import',
          headers: { cookie },
          payload: { csv },
        });
        expect(res.statusCode).toBe(200);
        const report = res.json<{
          total: number;
          created: number;
          skipped: number;
          rejected: { row: number; column?: string }[];
        }>();
        expect(report).toMatchObject({ total: 2, created: 1, skipped: 1 });
        expect(report.rejected).toEqual([expect.objectContaining({ row: 3, column: 'roles' })]);
        // The new account gets an invitation link, like a single creation without a password.
        expect(tt.mailer.sent.at(-1)?.to).toBe('new@example.org');

        const users = (
          await tt.app.inject({ method: 'GET', url: '/api/users', headers: { cookie } })
        ).json<{ users: { id: string; email: string; roles: string[] }[] }>().users;
        const created = users.find((user) => user.email === 'new@example.org');
        expect(created?.roles).toEqual(['organizer', 'timekeeper']);

        await seedEvent(tt, users[0]?.id ?? '', 'grant-event');
        await tt.db.run(
          'INSERT INTO event_grants (user_id, event_id, granted_at) VALUES (?, ?, ?)',
          [created?.id ?? '', 'grant-event', 5],
        );
        const grants = (
          await tt.app.inject({ method: 'GET', url: '/api/users/grants', headers: { cookie } })
        ).json<{ grants: unknown[] }>().grants;
        expect(grants).toEqual([
          { userId: created?.id, eventId: 'grant-event', eventName: 'E', grantedAt: 5 },
        ]);

        const invalid = await tt.app.inject({
          method: 'POST',
          url: '/api/users/import',
          headers: { cookie },
          payload: { csv: 'email\nx@example.org' },
        });
        expect(invalid.statusCode).toBe(400);
        expect(invalid.json<{ error: string }>().error).toBe('invalid_csv');
      });

      it('rejects actions the role does not permit with 403 (Req 10.11)', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        await createUser(tt, admin, 'org@example.org', ['organizer']);
        await createUser(tt, admin, 'tk@example.org', ['timekeeper']);
        for (const email of ['org@example.org', 'tk@example.org']) {
          const cookie = cookieFrom(
            (await login(tt, email, 'a long enough password')).headers['set-cookie'],
          );
          for (const [method, url] of [
            ['GET', '/api/users'],
            ['GET', '/api/audit-log'],
          ] as const) {
            expect((await tt.app.inject({ method, url, headers: { cookie } })).statusCode).toBe(
              403,
            );
          }
        }
      });

      it('deactivation ends all sessions and rejects further logins (Req 10.7)', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const user = await createUser(tt, admin, 'org@example.org', ['organizer']);
        const first = cookieFrom(
          (await login(tt, 'org@example.org', 'a long enough password')).headers['set-cookie'],
        );
        const second = cookieFrom(
          (await login(tt, 'org@example.org', 'a long enough password')).headers['set-cookie'],
        );
        const res = await tt.app.inject({
          method: 'PATCH',
          url: `/api/users/${user.id}`,
          headers: { cookie: admin },
          payload: { active: false },
        });
        expect(res.statusCode).toBe(200);
        for (const cookie of [first, second]) {
          expect(
            (await tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } }))
              .statusCode,
          ).toBe(401);
        }
        const again = await login(tt, 'org@example.org', 'a long enough password');
        expect(again.statusCode).toBe(401);
        expect(again.json<{ message: string }>().message).toBe(GENERIC_LOGIN_ERROR);
      });

      it('does not allow removing the last active administrator', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const me = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: admin },
        });
        const id = me.json<{ user: { id: string } }>().user.id;
        for (const payload of [{ active: false }, { roles: ['organizer'] }]) {
          const res = await tt.app.inject({
            method: 'PATCH',
            url: `/api/users/${id}`,
            headers: { cookie: admin },
            payload,
          });
          expect(res.statusCode).toBe(409);
        }
      });

      it('keeps one active administrator when two administrators demote themselves concurrently', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const me = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: admin },
        });
        const firstId = me.json<{ user: { id: string } }>().user.id;
        const second = await createUser(tt, admin, 'admin2@example.org', ['administrator']);
        const secondCookie = cookieFrom(
          (await login(tt, 'admin2@example.org', 'a long enough password')).headers['set-cookie'],
        );
        // Two admins demote themselves at the same time. Exactly one must win; the other keeps
        // the last administrator. Without the users table lock both pass on PostgreSQL.
        const responses = await Promise.all([
          tt.app.inject({
            method: 'PATCH',
            url: `/api/users/${firstId}`,
            headers: { cookie: admin },
            payload: { roles: ['organizer'] },
          }),
          tt.app.inject({
            method: 'PATCH',
            url: `/api/users/${second.id}`,
            headers: { cookie: secondCookie },
            payload: { roles: ['organizer'] },
          }),
        ]);
        expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
        const rows = await tt.db.all<{ roles: string; active: number }>(
          'SELECT roles, active FROM users',
        );
        const activeAdmins = rows.filter((row) => {
          const roles = JSON.parse(row.roles) as string[];
          return Number(row.active) === 1 && roles.includes('administrator');
        });
        expect(activeAdmins).toHaveLength(1);
      });

      it('lets a user update their own name and password, ending the other sessions', async () => {
        const tt = await create();
        const first = await setupAdmin(tt);
        const second = cookieFrom(
          (await login(tt, ADMIN.email, ADMIN.password)).headers['set-cookie'],
        );
        const renamed = await tt.app.inject({
          method: 'PATCH',
          url: '/api/users/me',
          headers: { cookie: first },
          payload: { displayName: '  Olivia  ' },
        });
        expect(renamed.statusCode).toBe(200);
        expect(renamed.json<{ user: { displayName: string } }>().user.displayName).toBe('Olivia');

        const wrong = await tt.app.inject({
          method: 'PATCH',
          url: '/api/users/me',
          headers: { cookie: first },
          payload: { currentPassword: 'not the password', newPassword: 'a new long password' },
        });
        expect(wrong.statusCode).toBe(400);
        expect(wrong.json<{ error: string }>().error).toBe('invalid_current_password');

        const changed = await tt.app.inject({
          method: 'PATCH',
          url: '/api/users/me',
          headers: { cookie: first },
          payload: { currentPassword: ADMIN.password, newPassword: 'a new long password' },
        });
        expect(changed.statusCode).toBe(200);

        // The session that changed the password stays; the other one is gone.
        const me = (cookie: string) =>
          tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        expect((await me(first)).statusCode).toBe(200);
        expect((await me(second)).statusCode).toBe(401);
        // The old password no longer works; the new one does.
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(401);
        expect((await login(tt, ADMIN.email, 'a new long password')).statusCode).toBe(200);
      });

      it('rate limits guessing the current password and audits the failures', async () => {
        const tt = await create();
        const cookie = await setupAdmin(tt);
        const attempt = (currentPassword: string) =>
          tt.app.inject({
            method: 'PATCH',
            url: '/api/users/me',
            headers: { cookie },
            payload: { currentPassword, newPassword: 'a new long password' },
          });
        // Five failures are plain 400s; the sixth trips the limiter (more than
        // 5 within the window) and every later attempt is 429 — even with the
        // correct current password.
        for (let i = 0; i < 5; i++) {
          const res = await attempt('guessed wrong password');
          expect(res.statusCode).toBe(400);
          expect(res.json<{ error: string }>().error).toBe('invalid_current_password');
        }
        expect((await attempt('guessed wrong password')).statusCode).toBe(429);
        const blocked = await attempt(ADMIN.password);
        expect(blocked.statusCode).toBe(429);
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
        // The failures are in the audit log.
        const audit = await tt.app.inject({
          method: 'GET',
          url: '/api/audit-log?action=user.password.change_failed',
          headers: { cookie },
        });
        expect(audit.statusCode).toBe(200);
        expect(audit.json<{ entries: unknown[] }>().entries.length).toBeGreaterThanOrEqual(6);
        // After the lockout window the correct password works again.
        tt.clock.advance(11 * 60 * 1000);
        expect((await attempt(ADMIN.password)).statusCode).toBe(200);
      });

      it('lists own sessions and can end the other sessions or log out everywhere', async () => {
        const tt = await create();
        const first = await setupAdmin(tt);
        const second = cookieFrom(
          (await login(tt, ADMIN.email, ADMIN.password)).headers['set-cookie'],
        );
        const list = await tt.app.inject({
          method: 'GET',
          url: '/api/users/me/sessions',
          headers: { cookie: first },
        });
        expect(list.statusCode).toBe(200);
        const sessions = list.json<{ sessions: { current: boolean }[] }>().sessions;
        expect(sessions).toHaveLength(2);
        expect(sessions.filter((session) => session.current)).toHaveLength(1);

        const outOthers = await tt.app.inject({
          method: 'POST',
          url: '/api/users/me/sessions/logout-others',
          headers: { cookie: first },
        });
        expect(outOthers.statusCode).toBe(204);
        const me = (cookie: string) =>
          tt.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
        expect((await me(second)).statusCode).toBe(401);
        expect((await me(first)).statusCode).toBe(200);

        // A fresh login creates a second session again; logging out everywhere ends both.
        const third = cookieFrom(
          (await login(tt, ADMIN.email, ADMIN.password)).headers['set-cookie'],
        );
        const outAll = await tt.app.inject({
          method: 'DELETE',
          url: '/api/users/me/sessions',
          headers: { cookie: first },
        });
        expect(outAll.statusCode).toBe(204);
        expect(String(outAll.headers['set-cookie'])).toContain('open_timing_session=');
        expect((await me(first)).statusCode).toBe(401);
        expect((await me(third)).statusCode).toBe(401);
      });

      it('lets organizers grant a timekeeper access to an event only (Req 10.8)', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const orgUser = await createUser(tt, admin, 'org@example.org', ['organizer']);
        const tkUser = await createUser(tt, admin, 'tk@example.org', ['timekeeper']);
        await seedEvent(tt, orgUser.id, 'ev1');
        await seedEvent(tt, orgUser.id, 'ev2');
        const org = cookieFrom(
          (await login(tt, 'org@example.org', 'a long enough password')).headers['set-cookie'],
        );
        const tk = cookieFrom(
          (await login(tt, 'tk@example.org', 'a long enough password')).headers['set-cookie'],
        );

        // The timekeeper cannot manage grants.
        const denied = await tt.app.inject({
          method: 'PUT',
          url: `/api/events/ev1/grants/${tkUser.id}`,
          headers: { cookie: tk },
        });
        expect(denied.statusCode).toBe(403);
        // Granting a non-timekeeper is rejected; unknown event is 404.
        expect(
          (
            await tt.app.inject({
              method: 'PUT',
              url: `/api/events/ev1/grants/${orgUser.id}`,
              headers: { cookie: org },
            })
          ).statusCode,
        ).toBe(400);
        expect(
          (
            await tt.app.inject({
              method: 'PUT',
              url: `/api/events/nope/grants/${tkUser.id}`,
              headers: { cookie: org },
            })
          ).statusCode,
        ).toBe(404);
        const granted = await tt.app.inject({
          method: 'PUT',
          url: `/api/events/ev1/grants/${tkUser.id}`,
          headers: { cookie: org },
        });
        expect(granted.statusCode).toBe(204);
        expect(
          (
            await tt.app.inject({
              method: 'PUT',
              url: `/api/events/ev1/grants/${tkUser.id}`,
              headers: { cookie: org },
            })
          ).statusCode,
        ).toBe(204);
        const me = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: tk },
        });
        expect(me.json<{ eventGrants: string[] }>().eventGrants).toEqual(['ev1']);
        const list = await tt.app.inject({
          method: 'GET',
          url: '/api/events/ev1/grants',
          headers: { cookie: org },
        });
        expect(list.json<{ grants: unknown[] }>().grants).toHaveLength(1);
        const revoked = await tt.app.inject({
          method: 'DELETE',
          url: `/api/events/ev1/grants/${tkUser.id}`,
          headers: { cookie: org },
        });
        expect(revoked.statusCode).toBe(204);
      });
    });

    describe('password reset (Req 10.9)', () => {
      it('answers identically for known and unknown accounts', async () => {
        const tt = await create();
        await setupAdmin(tt);
        const known = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: ADMIN.email },
        });
        const unknown = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: 'ghost@example.org' },
        });
        expect(known.statusCode).toBe(202);
        expect(unknown.statusCode).toBe(202);
        expect(known.json()).toEqual(unknown.json());
        expect(tt.mailer.sent).toHaveLength(1);
        expect(tt.mailer.sent[0]?.to).toBe(ADMIN.email);
      });

      it('sets a new password with a single-use link and ends old sessions', async () => {
        const tt = await create();
        const oldSession = await setupAdmin(tt);
        await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: ADMIN.email },
        });
        const token = tt.mailer.lastToken();
        const confirm = (password: string) =>
          tt.app.inject({
            method: 'POST',
            url: '/api/auth/password-reset/confirm',
            payload: { token, password },
          });
        expect((await confirm('brand new password')).statusCode).toBe(204);
        expect((await confirm('another new password')).statusCode).toBe(400);
        expect((await login(tt, ADMIN.email, ADMIN.password)).statusCode).toBe(401);
        expect((await login(tt, ADMIN.email, 'brand new password')).statusCode).toBe(200);
        const me = await tt.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: oldSession },
        });
        expect(me.statusCode).toBe(401);
      });

      it('expires the link after 60 minutes', async () => {
        const tt = await create();
        await setupAdmin(tt);
        await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: ADMIN.email },
        });
        const token = tt.mailer.lastToken();
        tt.clock.advance(60 * 60_000 + 1);
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/confirm',
          payload: { token, password: 'brand new password' },
        });
        expect(res.statusCode).toBe(400);
      });

      it('a newer link invalidates the older one, and a bogus token is rejected', async () => {
        const tt = await create();
        await setupAdmin(tt);
        const request = () =>
          tt.app.inject({
            method: 'POST',
            url: '/api/auth/password-reset/request',
            payload: { email: ADMIN.email },
          });
        await request();
        const first = tt.mailer.lastToken();
        await request();
        const second = tt.mailer.lastToken();
        const confirm = (token: string) =>
          tt.app.inject({
            method: 'POST',
            url: '/api/auth/password-reset/confirm',
            payload: { token, password: 'brand new password' },
          });
        expect((await confirm(first)).statusCode).toBe(400);
        expect((await confirm('bogus')).statusCode).toBe(400);
        expect((await confirm(second)).statusCode).toBe(204);
      });

      it('stores only a hash of the token', async () => {
        const tt = await create();
        await setupAdmin(tt);
        await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: ADMIN.email },
        });
        const token = tt.mailer.lastToken();
        const rows = await tt.db.all<{ id: string }>('SELECT id FROM password_reset_tokens');
        expect(rows.map((r) => r.id)).not.toContain(token);
      });

      it('invites a user without a password by email', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie: admin },
          payload: { email: 'new@example.org', displayName: 'New', roles: ['timekeeper'] },
        });
        expect(res.statusCode).toBe(201);
        const token = tt.mailer.lastToken();
        const set = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/confirm',
          payload: { token, password: 'my first password' },
        });
        expect(set.statusCode).toBe(204);
        expect((await login(tt, 'new@example.org', 'my first password')).statusCode).toBe(200);
      });

      it('still answers 202 when email delivery fails', async () => {
        const tt = await create();
        await setupAdmin(tt);
        tt.mailer.failWith = new Error('smtp down');
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/auth/password-reset/request',
          payload: { email: ADMIN.email },
        });
        expect(res.statusCode).toBe(202);
      });
    });

    describe('audit log (Req 12.7)', () => {
      it('records authentication and administration events without secrets', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        await login(tt, ADMIN.email, 'wrong password!!');
        await login(tt, ADMIN.email, ADMIN.password);
        await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie: admin },
          payload: {
            email: 'o@example.org',
            displayName: 'O',
            roles: ['organizer'],
            password: 'a long enough password',
          },
        });
        const res = await tt.app.inject({
          method: 'GET',
          url: '/api/audit-log',
          headers: { cookie: admin },
        });
        const entries = res.json<{ entries: { action: string }[] }>().entries;
        expect(entries.map((e) => e.action)).toEqual(
          expect.arrayContaining(['setup.admin', 'login.failure', 'login.success', 'user.create']),
        );
        expect(res.body).not.toContain('a long enough password');
        expect(res.body).not.toContain(ADMIN.password);
      });

      it('filters by entity, action, user, time range and free text', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const rows = [
          [
            'a1',
            'event',
            'e1',
            'event.update',
            '{"name":"Old name"}',
            '{"name":"New name"}',
            'u1',
            1000,
          ],
          ['a2', 'user', 'u1', 'user.create', null, '{"email":"o@example.org"}', 'u1', 2000],
          ['a3', 'event', 'e2', 'event.delete', null, '{"reason":"duplicate"}', 'u2', 3000],
        ];
        for (const row of rows) {
          await tt.db.run(
            `INSERT INTO audit_entries (id, entity, entity_id, action, previous_value, details, user_id, changed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            row,
          );
        }
        const ids = async (query: string): Promise<string[]> => {
          const res = await tt.app.inject({
            method: 'GET',
            url: `/api/audit-log${query}`,
            headers: { cookie: admin },
          });
          expect(res.statusCode).toBe(200);
          return res.json<{ entries: { id: string }[] }>().entries.map((entry) => entry.id);
        };

        expect(await ids('?entity=event')).toEqual(['a3', 'a1']);
        expect(await ids('?action=user.create')).toEqual(['a2']);
        expect(await ids('?userId=u2')).toEqual(['a3']);
        expect(await ids('?from=1500&to=2500')).toEqual(['a2']);
        expect(await ids('?q=duplicate')).toEqual(['a3']);
        // Free text is case-insensitive and also matches stored JSON values.
        expect(await ids('?q=OLD%20NAME')).toEqual(['a1']);
        expect(await ids('?entity=event&userId=u1')).toEqual(['a1']);
        expect(await ids('?offset=1&limit=1&entity=event')).toEqual(['a1']);

        const invalid = await tt.app.inject({
          method: 'GET',
          url: '/api/audit-log?from=not-a-number',
          headers: { cookie: admin },
        });
        expect(invalid.statusCode).toBe(400);
      });
    });

    describe('operations dashboard (Req 12.7)', () => {
      it('reports version, database, counts, stations and live streams to administrators', async () => {
        const tt = await create();
        const admin = await setupAdmin(tt);
        const owner = (await tt.db.all<{ id: string }>('SELECT id FROM users LIMIT 1'))[0];
        await seedEvent(tt, owner?.id ?? '', 'ops-event');
        await tt.db.run(
          `INSERT INTO stations (id, event_id, name) VALUES ('st1', 'ops-event', 'Finish')`,
        );
        await tt.db.run(
          `INSERT INTO time_records (id, event_id, record_identifier, type, station_id, server_received_at, effective_time_ms, source, uncorrected, flagged_for_review, deleted)
           VALUES ('tr-ops', 'ops-event', 'rid-ops', 'finish', 'st1', 1234, 500, 'online', 0, 0, 0)`,
        );
        const unsubscribe = tt.bus.subscribe('ops-event', { send: () => {}, close: () => {} });
        try {
          const res = await tt.app.inject({
            method: 'GET',
            url: '/api/ops',
            headers: { cookie: admin },
          });
          expect(res.statusCode).toBe(200);
          const body = res.json<{
            version: string;
            uptimeSeconds: number;
            database: { dialect: string; sizeBytes: number };
            counts: Record<string, number>;
            stations: { id: string; name: string; eventName: string; lastUploadAt?: number }[];
            sse: { subscribers: number; byEvent: Record<string, number> };
            backups: unknown[];
          }>();
          expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
          expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
          expect(body.database.dialect).toBe(kind);
          expect(body.database.sizeBytes).toBeGreaterThan(0);
          expect(body.counts).toMatchObject({
            users: 1,
            events: 1,
            registrations: 0,
            timeRecords: 1,
          });
          expect(body.stations).toEqual([
            {
              id: 'st1',
              name: 'Finish',
              eventId: 'ops-event',
              eventName: 'E',
              lastUploadAt: 1234,
            },
          ]);
          expect(body.sse).toEqual({ subscribers: 1, byEvent: { 'ops-event': 1 } });
          expect(body.backups).toEqual([]);

          const filename = 'open-timing-2026-01-01T00-00-00-000Z.sqlite';
          const backupsDir = path.join(tt.config.dataDir, 'backups');
          fs.mkdirSync(backupsDir, { recursive: true });
          fs.writeFileSync(path.join(backupsDir, filename), 'backup-bytes');
          const list = await tt.app.inject({
            method: 'GET',
            url: '/api/backups',
            headers: { cookie: admin },
          });
          expect(list.json()).toEqual({
            backups: [expect.objectContaining({ filename, format: 'sqlite', sizeBytes: 12 })],
          });
          const download = await tt.app.inject({
            method: 'GET',
            url: `/api/backups/${filename}`,
            headers: { cookie: admin },
          });
          expect(download.statusCode).toBe(200);
          expect(download.headers['content-disposition']).toContain(filename);
          expect(download.body).toBe('backup-bytes');
          const missing = await tt.app.inject({
            method: 'GET',
            url: '/api/backups/open-timing-missing.sqlite',
            headers: { cookie: admin },
          });
          expect(missing.statusCode).toBe(404);
        } finally {
          unsubscribe();
        }

        expect((await tt.app.inject({ method: 'GET', url: '/api/ops' })).statusCode).toBe(401);
      });
    });
  });
}

async function seedEvent(t: TestApp, ownerId: string, id: string): Promise<void> {
  await t.db.run(
    `INSERT INTO events (id, owner_id, name, date, location, registration_deadline, registration_open, type, age_basis, time_resolution, sync_threshold_ms, certificates_enabled, results_published, email_confirmation_enabled, privacy_notice)
     VALUES (?, ?, 'E', '2026-06-01', 'L', 0, 1, 'individual_time_trial', 'event_date', 'milliseconds', 100, 1, 0, 0, '')`,
    [id, ownerId],
  );
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
