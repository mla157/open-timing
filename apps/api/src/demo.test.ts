/** Demo mode (roadmap 7.1): seeding, one-click sign-in and the reset. */
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, DEMO_EVENT_ID, DEMO_PASSWORD } from './demo.js';
import { DEMO_RESET_COOLDOWN_MS } from './routes/demo.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { Store } from './db/repositories.js';
import {
  CapturingMailer,
  cookieFrom,
  createTestApp,
  login,
  POSTGRES_URL,
  setupAdmin,
  type DbKind,
  type TestApp,
} from './test-helpers.js';

interface Json {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`demo mode (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async (env: Record<string, string> = { DEMO_MODE: 'true' }) => {
      t = await createTestApp(kind, env);
      const tt = t;
      const call = async (
        method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        url: string,
        cookie?: string,
        payload?: unknown,
      ) => {
        const res = await tt.app.inject({
          method,
          url,
          headers: cookie === undefined ? {} : { cookie },
          ...(payload !== undefined ? { payload: payload as object } : {}),
        });
        tt.clock.advance(1);
        return { status: res.statusCode, body: res.body, json: () => res.json<Json>(), res };
      };
      const signIn = async (role: 'administrator' | 'timekeeper') => {
        const res = await call('POST', '/api/demo/session', undefined, { role });
        expect(res.status).toBe(200);
        return cookieFrom(res.res.headers['set-cookie']);
      };
      return { tt, call, signIn };
    };

    it('seeds a demo event with a start list, records and published results', async () => {
      const { call, signIn } = await setup();
      const status = await call('GET', '/api/demo');
      expect(status.status).toBe(200);
      expect(status.json().enabled).toBe(true);
      expect(status.json().accounts).toHaveLength(2);

      const cookie = await signIn('administrator');
      const me = await call('GET', '/api/auth/me', cookie);
      expect(me.json().user.email).toBe(DEMO_ACCOUNTS[0].email);

      const startList = await call('GET', `/api/public/events/${DEMO_EVENT_ID}/start-list`);
      expect(startList.status).toBe(200);
      expect(startList.json().entries).toHaveLength(8);
      const results = await call('GET', `/api/public/events/${DEMO_EVENT_ID}/results`);
      expect(results.json().state).toBe('published');
      expect(results.json().results.length).toBeGreaterThan(0);
      // An unassigned record waits for the triage.
      const records = await call('GET', `/api/events/${DEMO_EVENT_ID}/time-records`, cookie);
      expect((records.json().records as Json[]).some((r) => r.registrationId === undefined)).toBe(
        true,
      );
    });

    it('signs in with the demo password at the normal login too', async () => {
      const { tt } = await setup();
      const res = await login(tt, DEMO_ACCOUNTS[1].email, DEMO_PASSWORD);
      expect(res.statusCode).toBe(200);
    });

    it('refuses password changes and ending sessions on the shared demo accounts', async () => {
      const { call, signIn } = await setup();
      const cookie = await signIn('administrator');

      const change = await call('PATCH', '/api/users/me', cookie, {
        currentPassword: DEMO_PASSWORD,
        newPassword: 'a brand new password',
      });
      expect(change.status).toBe(403);
      expect(change.json().error).toBe('forbidden');

      expect((await call('POST', '/api/users/me/sessions/logout-others', cookie)).status).toBe(403);
      expect((await call('DELETE', '/api/users/me/sessions', cookie)).status).toBe(403);

      // Changing the display name still works, and the demo password is unchanged.
      const renamed = await call('PATCH', '/api/users/me', cookie, { displayName: 'Demo Admin' });
      expect(renamed.status).toBe(200);
      expect(await signIn('administrator')).toBeTruthy();
    });

    it('resets everything a visitor changed, with a cooldown', async () => {
      const { tt, call, signIn } = await setup();
      const cookie = await signIn('administrator');
      const created = await call('POST', '/api/events', cookie, {
        name: 'Visitor event',
        date: '2026-01-01',
        location: 'Town',
        registrationDeadline: tt.clock.time + 100_000,
      });
      expect(created.status).toBe(201);

      const reset = await call('POST', '/api/demo/reset');
      expect(reset.status).toBe(200);
      expect((await call('POST', '/api/demo/reset')).status).toBe(429);
      tt.clock.advance(DEMO_RESET_COOLDOWN_MS);
      const lastReset = await call('POST', '/api/demo/reset');
      expect(lastReset.status).toBe(200);

      // The reset signed the caller in again; only the demo event is left.
      const after = cookieFrom(lastReset.res.headers['set-cookie']);
      const events = await call('GET', '/api/events', after);
      expect(events.json().events.map((e: Json) => e.id)).toEqual([DEMO_EVENT_ID]);
    });

    it('refuses to seed demo data over a database with real accounts', async () => {
      // A real instance (demo off) with its own administrator…
      t = await createTestApp(kind, {});
      await setupAdmin(t);
      // …must not be wiped by accidentally starting it with DEMO_MODE=true.
      const config = loadConfig({
        DEMO_MODE: 'true',
        DATA_DIR: t.config.dataDir,
        ...(t.config.webDistDir !== undefined ? { WEB_DIST_DIR: t.config.webDistDir } : {}),
      });
      await expect(
        buildApp(config, {
          store: new Store(t.db),
          mailer: new CapturingMailer(),
          now: t.clock.now,
        }),
      ).rejects.toThrow(/Refusing to start in demo mode/);
    });

    it('stays off without DEMO_MODE', async () => {
      const { call } = await setup({});
      expect((await call('GET', '/api/demo')).json()).toEqual({ enabled: false });
      const session = await call('POST', '/api/demo/session', undefined, {
        role: 'administrator',
      });
      expect(session.status).toBe(404);
      expect((await call('POST', '/api/demo/reset')).status).toBe(404);
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
